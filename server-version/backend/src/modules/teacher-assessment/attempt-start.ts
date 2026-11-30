import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Prisma, PrismaClient, TeacherAttempt } from '@prisma/client'
import { canonicalHash } from '../assessment-runtime/canonical'
import { compareTeacherInstants } from './wave-plan'
import { assertTeacherEnrollmentNotErased } from './withdrawal-index'
import { actorProof, denyAttempt, participantAttemptAccess, verifyAttemptExpiry, type ActorProof } from './attempt-access'
import { attemptManifest, initialModuleStates, longitudinalVisitPlan, participantManifest, singleVisitPlan, startInput } from './attempt-plan'
import { StudyCommandError } from './study-service'

type Access = Awaited<ReturnType<typeof participantAttemptAccess>>
type Wave = z.infer<typeof startInput>['wave']
const conflict=(code:string,message:string):never=>{throw new StudyCommandError(409,code,message)}
const checkpointDeadline=z.object({resumeUntil:z.string().nullable()})
const json=(value:unknown):Prisma.InputJsonValue=>JSON.parse(JSON.stringify(value))
const commandInput=actorProof.extend({key:z.uuid(),enrollmentId:z.uuid()})
async function databaseTime(tx:Prisma.TransactionClient) {
  const [row]=await tx.$queryRaw<{at:Date}[]>`SELECT date_trunc('milliseconds',clock_timestamp()) AS at`
  return row.at
}

async function createAttempt(tx:Prisma.TransactionClient,access:Access,wave:Wave) {
  const {enrollment,study,manifest}=access
  if (study.status!=='ACTIVE') return conflict('STUDY_CLOSED','研究已关闭新作答')
  const frozen=attemptManifest.parse(manifest.payload)
  if ((frozen.scenario==='C') === (wave==='SINGLE')) throw new StudyCommandError(422,'INVALID_WAVE','波次不适用于本研究')
  let layout:ReturnType<typeof singleVisitPlan>|ReturnType<typeof longitudinalVisitPlan>
  let earlyReason:string|null=null, startedAt:Date
  if (wave==='SINGLE') {
    const [counter]=await tx.$queryRaw<{starts:number}[]>`INSERT INTO teacher_start_counters(study_id,starts) VALUES (${study.id}::uuid,1)
      ON CONFLICT(study_id) DO UPDATE SET starts=teacher_start_counters.starts+1 RETURNING starts`
    startedAt=await databaseTime(tx)
    layout=singleVisitPlan(frozen,counter.starts)
  } else {
    const assignment=await tx.teacherFormAssignment.findUnique({where:{enrollmentId:enrollment.id}})
    const [approval]=await tx.$queryRaw<{reason:string}[]>`SELECT reason FROM teacher_early_wave_approvals
      WHERE enrollment_id=${enrollment.id}::uuid AND wave=${wave} AND owner_id=${study.ownerId} AND revoked_at IS NULL
      AND approved_at<=clock_timestamp() AND valid_until>clock_timestamp() FOR SHARE`
    startedAt=await databaseTime(tx)
    layout=longitudinalVisitPlan(frozen,manifest.publicationTerms,assignment,wave,startedAt.toISOString(),access.firstExposureAt)
    if (compareTeacherInstants(startedAt.toISOString(),layout.windowSnapshot.windowStart)<0) {
      if (!approval) return conflict('WAVE_NOT_OPEN','本波次尚未到建议时间，提前参加需要研究管理员授权')
      earlyReason=approval.reason
    }
  }
  const end='windowEnd' in layout.windowSnapshot ? layout.windowSnapshot.windowEnd : null
  const deadlines=[end,access.scopeExpiry?.toISOString(),access.profileExpiry?.toISOString()]
    .filter((v):v is string=>typeof v==='string').sort(compareTeacherInstants)
  const windowSnapshot={...layout.windowSnapshot,earlyReason,resumeUntil:deadlines[0]??null}
  const row=await tx.teacherAttempt.create({data:{id:randomUUID(),enrollmentId:enrollment.id,studyId:study.id,manifestId:manifest.id,
    wave,formId:layout.formId,formSequenceRow:layout.formSequenceRow,orderCondition:layout.orderCondition,moduleOrder:layout.moduleOrder,
    windowSnapshot:json(windowSnapshot),startedAt}})
  if (earlyReason) {
    const [valid]=await tx.$queryRaw<{ok:boolean}[]>`SELECT valid_until>clock_timestamp() AS ok FROM teacher_early_wave_approvals
      WHERE enrollment_id=${enrollment.id}::uuid AND wave=${wave}`
    if (!valid?.ok) return conflict('WAVE_NOT_OPEN','提前参加的授权已到期')
  }
  return row
}

async function allowResume(tx:Prisma.TransactionClient,access:Access,attempt:TeacherAttempt) {
  if (attempt.manifestId!==access.manifest.id) return conflict('MANIFEST_CONFLICT','作答与原发布清单不一致')
  if (attempt.state==='INVALIDATED') return conflict('ATTEMPT_INVALIDATED','本次作答已被技术作废，请联系研究负责人')
  if (access.study.status==='CLOSED' && !attempt.submittedAt) {
    const {resumeUntil}=checkpointDeadline.parse(attempt.windowSnapshot)
    if (resumeUntil && compareTeacherInstants((await databaseTime(tx)).toISOString(),resumeUntil)>0)
      return conflict('RESUME_WINDOW_CLOSED','本次作答已超过原恢复期限')
  }
}

export async function startTeacherAttempt(db:PrismaClient,request:ActorProof & {enrollmentId:string;key:string},body:unknown) {
  if (!commandInput.safeParse(request).success) return denyAttempt()
  const input=startInput.parse(body), enrollmentId=request.enrollmentId.toLowerCase(),key=request.key.toLowerCase()
  return db.$transaction(async tx=>{
    const access=await participantAttemptAccess(tx,enrollmentId,request)
    const {enrollment,actorId,manifest}=access
    await assertTeacherEnrollmentNotErased(tx,enrollment.projectId,enrollment.studyId,enrollment.existingIdentityRef,key)
    const requestHash=canonicalHash({operation:'startOrResume',enrollmentId,input})
    const previous=await tx.teacherStudyCommand.findUnique({where:{actorId_idempotencyKey:{actorId,idempotencyKey:key}}})
    if (previous && previous.requestHash!==requestHash) return conflict('IDEMPOTENCY_CONFLICT','请求键已用于其他操作')
    // Epochs beyond 1 require an explicit, separately authorized retest. A retry never opens a new epoch.
    let attempt=await tx.teacherAttempt.findUnique({where:{enrollmentId_wave_attemptEpoch:{enrollmentId,wave:input.wave,attemptEpoch:1}}})
    if (previous && (!attempt || z.object({data:z.object({attemptId:z.uuid()})}).parse(previous.result).data.attemptId!==attempt.id))
      return conflict('ATTEMPT_UNAVAILABLE','原作答记录不可用，请联系研究负责人')
    if (attempt) {
      await allowResume(tx,access,attempt)
      if (!previous && attempt.state==='PAUSED') attempt=await tx.teacherAttempt.update({where:{id:attempt.id,revision:attempt.revision,state:'PAUSED'},
        data:{state:'IN_PROGRESS',revision:{increment:1}}})
    } else attempt=await createAttempt(tx,access,input.wave)
    const publicManifest=participantManifest(attemptManifest.parse(manifest.payload),attempt.moduleOrder)
    const result={revision:attempt.revision,data:{attemptId:attempt.id,attemptEpoch:attempt.attemptEpoch,revision:attempt.revision,
      manifest:publicManifest,modules:initialModuleStates(publicManifest),formId:attempt.formId,wave:attempt.wave}}
    if (!previous) await tx.teacherStudyCommand.create({data:{id:randomUUID(),actorId,studyId:enrollment.studyId,idempotencyKey:key,requestHash,result:json(result)}})
    await verifyAttemptExpiry(tx,access)
    return previous ? previous.result as typeof result : result
  })
}
