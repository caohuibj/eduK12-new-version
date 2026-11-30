import { randomUUID } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { encryptField } from '../../utils/encryption'
import { canonicalHash } from '../assessment-runtime/canonical'
import { lockArtifactRatingSlot } from './artifact-rating-queue'
import type { RatingAccount } from './artifact-rating-access'
import { protectRatingMarks, ratingDraft, readRatingMarks, reviseRatingMarks, submittedArtifactRatings, submittedSeat } from './artifact-rating-marks'
import type { DeliveryProvider } from './attempt-delivery'
import { resolveTeacherRatings, type TeacherRatingSeat } from './rating'
import { StudyCommandError } from './study-service'
import { fingerprint } from './withdrawal-index'

const submitSchema=z.object({expectedRevision:z.number().int().positive()}).strict()
const received=z.object({revision:z.number().int().positive(),data:z.object({ratingId:z.uuid(),revision:z.number().int().positive(),
  state:z.enum(['DRAFT','RATING_PENDING','ADJUDICATION_PENDING','FINAL'])}).strict()}).strict()
const conflict=(code:string,message:string):never=>{throw new StudyCommandError(409,code,message)}
export async function writeArtifactRating(db:PrismaClient,account:RatingAccount,ratingId:string,operation:'draft'|'submit',
    raw:unknown,keyValue:unknown,provider:DeliveryProvider,matchRevision?:number) {
  const key=z.uuid().parse(keyValue).toLowerCase()
  const draft=operation==='draft'?ratingDraft.parse(raw):null
  const submit=operation==='submit'?submitSchema.parse(raw):null
  return db.$transaction(async tx=>{
    const commandLock=canonicalHash([account.userId,key])
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${commandLock},0))`
    const {item,work,studyId,secret,verify,assignmentId,latest:row,superseded}=await lockArtifactRatingSlot(tx,account,{ratingId,command:true},provider)
    const hash=fingerprint(secret,'teacher-artifact-rating-command-v1',canonicalHash({
      ratingId,operation,input:draft??submit,responseSnapshotHash:work.responseSnapshotHash,...(matchRevision===undefined?{}:{matchRevision})}))
    const receiptKey={actorId:account.userId,idempotencyKey:key}
    const previous=await tx.teacherStudyCommand.findUnique({where:{actorId_idempotencyKey:receiptKey}})
    if(previous){
      if(previous.studyId!==studyId || previous.evidenceArtifactId!==work.sources[0].sourceRef || previous.requestHash!==hash) return conflict('IDEMPOTENCY_CONFLICT','请求键已用于其他操作')
      const saved=received.parse(previous.result)
      await verify()
      return saved
    }
    if(superseded) return conflict('RATING_SUPERSEDED','评分已有新版本，请重新打开队列')
    const current=row?.revision??1
    if((draft?.revision??submit?.expectedRevision)!==current || (matchRevision!==undefined && matchRevision!==current)){
      throw new StudyCommandError(409,'REVISION_CONFLICT','评分版本已更新',[{path:'revision',currentRevision:current}])
    }
    if(row?.state==='SUBMITTED') return conflict('STAGE_LOCKED','评分已提交')
    const revision=current+1,artifactId=work.sources[0].sourceRef
    let state:z.infer<typeof received>['data']['state']='DRAFT'
    const savedMarks=readRatingMarks(row,work.responseSnapshotHash)
    if(draft){
      const value=reviseRatingMarks(work,savedMarks,draft)
      const marksCipher=protectRatingMarks(ratingId,assignmentId,work.responseSnapshotHash,value)
      if(row) await tx.teacherArtifactRating.update({where:{id:row.id,revision:current,state:'DRAFT'},data:{marksCipher,revision}})
      else await tx.teacherArtifactRating.create({data:{id:ratingId,assignmentId,generation:1,revision,state:'DRAFT',
        responseSnapshotHash:work.responseSnapshotHash,rubricVersion:work.rubricVersion,marksCipher}})
    }else{
      if(!row) throw new StudyCommandError(422,'INVALID_INPUT','请先填写量规再提交')
      const submitted=await submittedArtifactRatings(tx,artifactId)
      // Once an independent submission exists, replacing that seat is a supervised revision.
      if(submitted.some(r=>r.assignment.seat===item.assignmentRole || r.assignment.actorUserId===account.userId)){
        return conflict('RATING_CONFLICT','该席位已有冻结评分')
      }
      const peerSeats=submitted.map(submittedSeat)
      const mine:TeacherRatingSeat={raterId:assignmentId,role:item.assignmentRole,state:'SUBMITTED',
        responseSnapshotHash:work.responseSnapshotHash,rubricVersion:work.rubricVersion,...savedMarks}
      let facts:ReturnType<typeof resolveTeacherRatings>
      try {facts=resolveTeacherRatings(work,[...peerSeats,mine])}
      catch {throw new StudyCommandError(422,'INVALID_INPUT','提交前请核对完整维度、证据和评阅摘要')}
      const changed=await tx.$executeRaw`UPDATE teacher_artifact_ratings SET state='SUBMITTED',revision=revision+1,submitted_at=clock_timestamp()
        WHERE id=${ratingId}::uuid AND revision=${current} AND state='DRAFT'`
      if(!changed) return conflict('REVISION_CONFLICT','评分版本已更新')
      const inputs=[...submitted,{...row,revision}].map(r=>({id:r.id,revision:r.revision,marksHash:canonicalHash(r.marksCipher)})).sort((a,b)=>a.id.localeCompare(b.id))
      const resultSource={artifactId,responseSnapshotHash:work.responseSnapshotHash,rubricVersion:work.rubricVersion,scoringVersion:'1.0.0',inputs}
      await tx.teacherArtifactRatingResult.create({data:{id:randomUUID(),artifactId,inputHash:canonicalHash(resultSource),
        state:facts.state,factsCipher:encryptField({...resultSource,facts})}})
      state=facts.state
    }
    const result={revision,data:{ratingId,revision,state}}
    await tx.teacherStudyCommand.create({data:{id:randomUUID(),...receiptKey,studyId,evidenceArtifactId:artifactId,requestHash:hash,result}})
    await verify()
    return result
  })
}
