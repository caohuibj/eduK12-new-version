import { randomUUID } from 'node:crypto'
import { type PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { fingerprint, withdrawalKey, withdrawalSubject, withdrawalCommandIdentity } from './withdrawal-index'
import { canonicalHash } from '../assessment-runtime/canonical'
import { hashResearchCredential } from '../survey/identity.service'
import { StudyCommandError } from './study-service'

const scopeSchema = z.enum(['STOP_FUTURE','DELETE_IDENTIFIABLE'])
const commandSchema = z.object({
  scope:scopeSchema, reason:z.string().max(2000).optional(), expectedRevision:z.number().int().positive(),
}).strict()
const credentials = z.object({
  enrollmentId:z.uuid(), key:z.uuid(), accessCredential:z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  researchCode:z.string().regex(/^R-[A-Z0-9]{8,32}$/), matchRevision:z.number().int().positive().optional(),
}).strict()
type Scope = z.infer<typeof scopeSchema>
type Result = {data:{withdrawalReceiptId:string;state:'STOPPED'|'DELETED';scope:Scope;receivedAt:string}; revision:number}
const denied = ():never => { throw new StudyCommandError(403,'SCOPE_DENIED','当前凭据无法核对本次参加记录') }
const enrollmentDigest = (id:string) => canonicalHash(['teacher-enrollment-v1',id])

export async function withdrawTeacherParticipant(db:PrismaClient, rawContext:z.infer<typeof credentials>, rawBody:unknown):Promise<Result> {
  const parsed=credentials.safeParse(rawContext)
  if (!parsed.success) return denied()
  const {accessCredential,researchCode,matchRevision}=parsed.data
  const id=parsed.data.enrollmentId.toLowerCase(), key=parsed.data.key.toLowerCase()
  const digest=enrollmentDigest(id), input=commandSchema.parse(rawBody)
  return db.$transaction(async tx => {
    // Discovery supplies a project for authentication only. Reread private state after acquiring the identity lock.
    const live=await tx.teacherEnrollment.findUnique({where:{id},select:{studyId:true,study:{select:{projectId:true}}}})
    const erased=live ? null : await tx.teacherWithdrawalReceipt.findFirst({where:{enrollmentDigest:digest},select:{studyId:true,projectId:true}})
    const studyId=live?.studyId ?? erased?.studyId
    const projectId=live?.study.projectId ?? erased?.projectId
    if (!studyId || !projectId) return denied()
    // Survey's own withdrawal locks project then identity. The first HMAC key insert also needs the project FK lock.
    await tx.$queryRaw`SELECT id FROM survey_projects WHERE id=${projectId} FOR KEY SHARE`
    const [actor]=await tx.$queryRaw<{id:string}[]>`
      SELECT id FROM survey_participants WHERE project_id=${projectId} AND research_code=${researchCode}
        AND credential_hash=${hashResearchCredential(accessCredential)} AND status IN ('ACTIVE','REVOKED','WITHDRAWN') FOR UPDATE`
    if (!actor) return denied()
    const enrollment=await tx.teacherEnrollment.findUnique({where:{id}})
    if (enrollment && (enrollment.existingIdentityRef !== actor.id || enrollment.studyId !== studyId)) return denied()
    const secret=await withdrawalKey(tx,projectId)
    const subjectDigest=withdrawalSubject(secret,studyId,actor.id)
    const prior=await tx.teacherWithdrawalReceipt.findMany({where:{studyId,enrollmentDigest:digest,subjectDigest},orderBy:{revision:'desc'}})
    if (!enrollment && !prior.some(row=>row.scope==='DELETE_IDENTIFIABLE')) return denied()
    const command=withdrawalCommandIdentity(secret,actor.id,key)
    const surveyActor='survey-participant:'+actor.id
    const requestHash=fingerprint(secret,'withdraw-command',canonicalHash({id,input,matchRevision:matchRevision ?? null}))
    const previous=await tx.teacherStudyCommand.findUnique({where:{actorId_idempotencyKey:command}})
    if (previous) {
      if (previous.requestHash !== requestHash)
        throw new StudyCommandError(409,'IDEMPOTENCY_CONFLICT','请求键已用于不同的操作')
      return previous.result as Result
    }

    const used=await tx.teacherStudyCommand.findUnique({where:{actorId_idempotencyKey:{actorId:surveyActor,idempotencyKey:key}},select:{id:true}})
    if (used) throw new StudyCommandError(409,'IDEMPOTENCY_CONFLICT','请求键已用于其他操作')
    const revision=enrollment?.revision ?? prior[0].revision
    if (input.expectedRevision !== revision || (matchRevision !== undefined && matchRevision !== revision))
      throw new StudyCommandError(409,'REVISION_CONFLICT','参加记录版本已变化',[{path:'expectedRevision',currentRevision:revision}])
    if (!enrollment && input.scope === 'STOP_FUTURE') throw new StudyCommandError(409,'STATE_CONFLICT','本次参加记录已删除')
    let receipt=prior.find(row=>row.scope===input.scope)
    if (!receipt) {
      receipt=await tx.teacherWithdrawalReceipt.create({data:{id:randomUUID(),studyId,projectId,enrollmentDigest:digest,subjectDigest,
        scope:input.scope,revision:revision+1}})
      if (input.scope==='STOP_FUTURE') {
        await tx.teacherEnrollment.update({where:{id},data:{withdrawnAt:receipt.receivedAt,revision:receipt.revision}})
      } else {
        await tx.teacherStudyCommand.deleteMany({where:{studyId,actorId:surveyActor}})
        await tx.teacherEnrollment.delete({where:{id}})
        // The original Survey identity and independently provisioned project eligibility serve other studies.
      }
    }
    const result:Result={revision:receipt.revision,data:{withdrawalReceiptId:receipt.id,scope:input.scope,
      state:input.scope==='STOP_FUTURE'?'STOPPED':'DELETED',receivedAt:receipt.receivedAt.toISOString()}}
    await tx.teacherStudyCommand.create({data:{id:randomUUID(),studyId,...command,requestHash,result}})
    return result
  })
}
