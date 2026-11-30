import { randomUUID } from 'node:crypto'
import { type Prisma, type PrismaClient, type TeacherArtifactRating } from '@prisma/client'
import { z } from 'zod'
import { decryptField, encryptField } from '../../utils/encryption'
import { canonicalHash } from '../assessment-runtime/canonical'
import { denyAttempt } from './attempt-access'
import { lockRatingAuthority, type RatingAccount } from './artifact-rating-access'
import { protectRatingMarks, readRatingMarks } from './artifact-rating-marks'
import { StudyCommandError } from './study-service'
import { fingerprint, withdrawalKey } from './withdrawal-index'

type Tx=Prisma.TransactionClient
const input=z.object({reason:z.string().min(1).refine(s=>!!s.trim()),expectedRevision:z.number().int().positive()}).strict()
const resultSchema=z.object({revision:z.number().int().positive(),data:z.object({ratingId:z.uuid(),revision:z.number().int().positive(),
  supersedesId:z.uuid(),affectedReportState:z.literal('SUPERSEDED')}).strict()}).strict()
const digest=z.string().regex(/^[a-f0-9]{64}$/)
const scoreSource=z.object({artifactId:z.uuid(),responseSnapshotHash:digest,rubricVersion:z.string(),scoringVersion:z.string(),
  inputs:z.array(z.object({id:z.uuid(),revision:z.number().int().positive(),marksHash:digest}).strict()),facts:z.unknown()}).strict()
const conflict=(code:string,message:string):never=>{throw new StudyCommandError(409,code,message)}

async function supervisorSlot(tx:Tx,account:RatingAccount,by:{artifactId:string}|{id:string}) {
  const grant=await tx.teacherArtifactRatingSupervisor.findFirst({where:{...by,actorUserId:account.userId,revokedAt:null},
    select:{id:true,artifactId:true,sourceHash:true,artifact:{select:{itemId:true,attempt:{select:{enrollment:{select:{
      id:true,existingIdentityRef:true,projectId:true}}}}}}}})
  if(!grant) return denyAttempt()
  const subject=grant.artifact.attempt.enrollment
  const {access,verify}=await lockRatingAuthority(tx,account,subject,grant.id,'SUPERVISOR')
  const [live]=await tx.$queryRaw<{id:string}[]>`SELECT ev.id FROM teacher_evidence_artifacts ev JOIN teacher_attempts a ON ev.teacher_attempt_id=a.id
    WHERE ev.id=${grant.artifactId}::uuid AND ev.source_hash=${grant.sourceHash} AND ev.state='SEALED'
      AND a.enrollment_id=${subject.id}::uuid AND a.manifest_id=${access.manifest.id}::uuid AND a.state<>'INVALIDATED' FOR SHARE OF a,ev`
  if(!live) return denyAttempt()
  return {grant,access,verify}
}

export async function listRatingSupervision(db:PrismaClient,account:RatingAccount,rawCursor:unknown) {
  const cursor=z.uuid().optional().parse(rawCursor)?.toLowerCase()
  let after=cursor
  const items:{assignmentId:string;itemId:string;ratings:{ratingId:string;revision:number;seat:string}[]}[]=[]
  while(items.length<21){
    const rows=await db.teacherArtifactRatingSupervisor.findMany({where:{actorUserId:account.userId,revokedAt:null,
      ...(after?{id:{gt:after}}:{}),artifact:{attempt:{enrollment:{withdrawnAt:null,...(account.projectId?{projectId:account.projectId}:{})}}}},
      select:{id:true},orderBy:{id:'asc'},take:21})
    for(const row of rows){
      try{
        const entry=await db.$transaction(async tx=>{
          const {grant,verify}=await supervisorSlot(tx,account,{id:row.id})
          const current=await tx.teacherArtifactRating.findMany({where:{assignment:{artifactId:grant.artifactId},state:'SUBMITTED',successor:null},
            select:{id:true,revision:true,assignment:{select:{seat:true}}},orderBy:{id:'asc'}})
          await verify()
          return {assignmentId:grant.id,itemId:grant.artifact.itemId,ratings:current.map(r=>({ratingId:r.id,revision:r.revision,seat:r.assignment.seat}))}
        })
        items.push(entry)
        if(items.length===21) break
      }catch(error){if(!(error instanceof StudyCommandError) || error.status!==403) throw error}
    }
    if(rows.length<21) break
    after=rows[rows.length-1].id
  }
  if(!items.length){
    if(!cursor) return denyAttempt()
    await db.$transaction(async tx=>{const {verify}=await supervisorSlot(tx,account,{id:cursor});await verify()})
  }
  return {revision:1,data:{items:items.slice(0,20),nextCursor:items.length>20?items[19].assignmentId:null}}
}

async function nextRating(tx:Tx,old:TeacherArtifactRating,reset:boolean) {
  const id=randomUUID()
  const marks=reset?{dimensions:{},evidenceSummary:''}:readRatingMarks(old,old.responseSnapshotHash)
  return tx.teacherArtifactRating.create({data:{id,assignmentId:old.assignmentId,supersedesId:old.id,
    generation:old.generation+1,revision:old.revision+1,state:'DRAFT',responseSnapshotHash:old.responseSnapshotHash,
    rubricVersion:old.rubricVersion,marksCipher:protectRatingMarks(id,old.assignmentId,old.responseSnapshotHash,marks)}})
}

async function supersedeResults(tx:Tx,artifactId:string,correctionId:string,changed:ReadonlyMap<string,number>) {
  const snapshots=await tx.teacherArtifactRatingResult.findMany({where:{artifactId,supersessions:{none:{}}},
    select:{id:true,inputHash:true,factsCipher:true}})
  const links:{resultId:string;correctionId:string}[]=[]
  for(const snapshot of snapshots){
    const {facts:_facts,...source}=scoreSource.parse(decryptField(snapshot.factsCipher))
    if(source.artifactId!==artifactId || canonicalHash(source)!==snapshot.inputHash) return conflict('EVIDENCE_CONFLICT','历史评分输入未通过版本核对')
    if(source.inputs.some(r=>changed.get(r.id)===r.revision)) links.push({resultId:snapshot.id,correctionId})
  }
  if(links.length) await tx.teacherArtifactResultSupersession.createMany({data:links})
}

export async function reopenArtifactRating(db:PrismaClient,account:RatingAccount,ratingId:string,raw:unknown,rawKey:unknown,matchRevision?:number) {
  const body=input.parse(raw),key=z.uuid().parse(rawKey).toLowerCase()
  return db.$transaction(async tx=>{
    const lock=canonicalHash([account.userId,key])
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${lock},0))`
    const ref=await tx.teacherArtifactRating.findUnique({where:{id:ratingId},select:{assignment:{select:{artifactId:true,seat:true}}}})
    if(!ref) return denyAttempt()
    const artifactId=ref.assignment.artifactId
    const {access,grant,verify}=await supervisorSlot(tx,account,{artifactId})
    const secret=await withdrawalKey(tx,access.enrollment.projectId)
    const requestHash=fingerprint(secret,'teacher-rating-reopen-v1',canonicalHash({ratingId,supervisorId:grant.id,body,matchRevision:matchRevision??null}))
    const actorKey={actorId:account.userId,idempotencyKey:key}
    const previous=await tx.teacherStudyCommand.findUnique({where:{actorId_idempotencyKey:actorKey}})
    if(previous){
      if(previous.studyId!==access.enrollment.studyId || previous.requestHash!==requestHash) return conflict('IDEMPOTENCY_CONFLICT','请求键已用于其他操作')
      const receipt=resultSchema.parse(previous.result)
      await verify()
      return receipt
    }
    const old=await tx.teacherArtifactRating.findUniqueOrThrow({where:{id:ratingId},include:{successor:{select:{id:true}}}})
    if(old.successor) return conflict('RATING_SUPERSEDED','该评分已有修订版本')
    if(old.state!=='SUBMITTED') return conflict('STAGE_LOCKED','仅可重新打开已提交的评分')
    if(body.expectedRevision!==old.revision || (matchRevision!==undefined && matchRevision!==old.revision)){
      throw new StudyCommandError(409,'REVISION_CONFLICT','评分版本已更新',[{path:'expectedRevision',currentRevision:old.revision}])
    }
    const replacement=await nextRating(tx,old,false)
    const changed=new Map([[old.id,old.revision]])
    const dependent:{assignmentId:string;previousId:string|null;replacementId:string}[]=[]
    if(ref.assignment.seat!=='ADJUDICATOR'){
      const judges=await tx.teacherArtifactRatingAssignment.findMany({where:{artifactId,seat:'ADJUDICATOR'},
        select:{id:true,ratings:{orderBy:{generation:'desc'},take:1}}})
      for(const judge of judges){
        const current=judge.ratings[0]
        if(current){
          changed.set(current.id,current.revision)
          const next=await nextRating(tx,current,true)
          dependent.push({assignmentId:judge.id,previousId:current.id,replacementId:next.id})
        }else{
          // A reviewer may have an unsaved form at revision 1. Its old reasons cannot be submitted after an original changes.
          await tx.teacherArtifactRating.create({data:{id:judge.id,assignmentId:judge.id,generation:1,revision:2,state:'DRAFT',
            responseSnapshotHash:old.responseSnapshotHash,rubricVersion:old.rubricVersion,
            marksCipher:protectRatingMarks(judge.id,judge.id,old.responseSnapshotHash,{dimensions:{},evidenceSummary:''})}})
          dependent.push({assignmentId:judge.id,previousId:null,replacementId:judge.id})
        }
      }
    }
    const correctionId=randomUUID()
    await tx.teacherArtifactRatingCorrection.create({data:{id:correctionId,supervisorId:grant.id,previousRatingId:old.id,
      replacementRatingId:replacement.id,reasonCipher:encryptField({correctionId,reason:body.reason,dependent})}})
    await supersedeResults(tx,artifactId,correctionId,changed)
    const result={revision:replacement.revision,data:{ratingId:replacement.id,revision:replacement.revision,supersedesId:old.id,affectedReportState:'SUPERSEDED' as const}}
    await tx.teacherStudyCommand.create({data:{id:randomUUID(),...actorKey,studyId:access.enrollment.studyId,evidenceArtifactId:artifactId,requestHash,result}})
    await verify()
    return result
  })
}
