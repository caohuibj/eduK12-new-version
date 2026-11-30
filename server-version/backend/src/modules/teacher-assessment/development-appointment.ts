import { randomUUID } from 'node:crypto'
import type { Prisma, PrismaClient, TeacherAttempt } from '@prisma/client'
import { z } from 'zod'
import type { DeliveryProvider } from './attempt-delivery'
import { participantAttemptAccess, verifyAttemptExpiry, type ActorProof } from './attempt-access'
import { attemptManifest } from './attempt-plan'
import { developmentEvidence, readDevelopmentDraft, type DevelopmentLesson } from './development-draft'
import { developmentAssignment, type DevelopmentLessonAssignment } from './learning-c'
import { nativeIdentitySelect, verifyNativeChild } from './native-host'
import { verifyPracticeVersion } from './practice-delivery'
import { StudyCommandError } from './study-service'
import { compareTeacherInstants } from './wave-plan'

export const lessonId=z.enum(['C-L01','C-L02'])
const waveSchema=z.enum(['T1','T2'])
const treatment=z.object({order:z.array(lessonId).length(2),SELF:lessonId,ASSIGNED:lessonId}).strict()
  .refine(t=>new Set(t.order).size===2 && t.SELF!==t.ASSIGNED)
type Access=Awaited<ReturnType<typeof participantAttemptAccess>>
type Tx=Prisma.TransactionClient
const conflict=(code:string,message:string):never=>{throw new StudyCommandError(409,code,message)}
export async function checkDevelopmentSources(tx:Tx,attempt:TeacherAttempt) {
  if (attempt.sessionKey==='CORE') return
  const core=await tx.teacherAttempt.findUnique({where:{id:attempt.coreAttemptId!},select:{state:true}})
  if (!core || core.state==='INVALIDATED') return conflict('ATTEMPT_INVALIDATED','本波次核心访次已作废')
  if (attempt.t1NativeId) {
    const start=await tx.situationalAttempt.findUnique({where:{id:attempt.t1NativeId},select:{status:true,teacherAttempt:{select:{state:true,coreAttempt:{select:{state:true}}}}}})
    if (!start?.teacherAttempt || start.teacherAttempt.state==='INVALIDATED' || start.teacherAttempt.coreAttempt?.state==='INVALIDATED' || !['IN_PROGRESS','COMPLETED'].includes(start.status))
      return conflict('ATTEMPT_INVALIDATED','原学习案例已作废')
  }
}

function endedAt(source:DevelopmentLesson,draft:ReturnType<typeof readDevelopmentDraft>) {
  if (source.currentStage(draft.assignment,draft.records.map(record=>record.receipt))!==null) return null
  developmentEvidence(source,draft)
  return draft.records.at(-1)!.confirmedAt
}

// A participant may finish T1 after booking T2 or between the two delayed tasks.
export async function priorEndAtPresentation(tx:Tx,parent:TeacherAttempt,source:DevelopmentLesson) {
  if (!parent.t1NativeId) return conflict('LESSON_UNASSIGNED','缺少原生 T1 启动记录')
  const child=await tx.situationalAttempt.findUniqueOrThrow({where:{id:parent.t1NativeId},select:{...nativeIdentitySelect,teacherDraftCipher:true,teacherAttempt:true}})
  const prior=child.teacherAttempt
  if (!prior || prior.enrollmentId!==parent.enrollmentId || prior.manifestId!==parent.manifestId || prior.wave!=='T1' || prior.sessionKey!==parent.sessionKey)
    return conflict('MANIFEST_CONFLICT','原学习会话关联不一致')
  return endedAt(source,readDevelopmentDraft(child,prior))
}

async function schedule(tx:Tx,access:Access,requested:string,provider:DeliveryProvider) {
  const wave=waveSchema.parse(requested), frozen=attemptManifest.parse(access.manifest.payload)
  if (frozen.scenario!=='C') return conflict('INVALID_WAVE','独立学习预约仅适用于发展追踪研究')
  const allocation=await tx.teacherFormAssignment.findUnique({where:{enrollmentId:access.enrollment.id}})
  const conditions=treatment.safeParse(allocation?.learningCondition)
  if (!conditions.success) return conflict('ALLOCATION_UNAVAILABLE','缺少原始学习分派')
  const catalog=provider('C')
  if (catalog.bankHash!==frozen.bankHash || catalog.bankId!==frozen.bankId) return conflict('MANIFEST_CONFLICT','课程题库版本不一致')
  verifyPracticeVersion(frozen,access.manifest.publicationTerms,catalog.practice.contentHash)
  const enrollmentId=access.enrollment.id
  const rows=await tx.teacherAttempt.findMany({where:{enrollmentId,manifestId:access.manifest.id,attemptEpoch:1,wave:{in:wave==='T2'?['T1','T2']:['T1']}}})
  const core=rows.find(row=>row.wave===wave && row.sessionKey==='CORE')
  const entries=[]
  let priorPending=false
  for (const caseId of conditions.data.order) {
    const binding=frozen.moduleBindings.find(m=>m.moduleId===caseId)
    if (!binding) continue
    const slot=catalog.slots.get(caseId), lesson=slot?.development
    if (!lesson || binding.instrumentKey!==caseId || slot.instrumentVersion!==binding.instrumentVersion ||
        binding.definitionHash!==lesson.native.runtime.sourceDefinitionHash || binding.compiledRuntimeHash!==lesson.native.runtime.compiledRuntimeHash)
      return conflict('MANIFEST_CONFLICT','学习案例与冻结发布清单不一致')
    const condition=conditions.data.SELF===caseId?'SELF' as const:'ASSIGNED' as const
    let previous:Extract<DevelopmentLessonAssignment,{wave:'T2'}>['t1Start']|undefined
    let t1NativeId:string|null=null
    if (wave==='T2') {
      const prior=rows.find(r=>r.wave==='T1' && r.sessionKey===caseId)
      if (prior && prior.state!=='INVALIDATED') {
        const child=await tx.situationalAttempt.findUnique({where:{teacherAttemptId_teacherModuleId_attemptEpoch:{
          teacherAttemptId:prior.id,teacherModuleId:caseId,attemptEpoch:prior.attemptEpoch}},select:{...nativeIdentitySelect,teacherDraftCipher:true,startedAt:true}})
        if (child && ['IN_PROGRESS','COMPLETED'].includes(child.status)) {
          await checkDevelopmentSources(tx,prior)
          verifyNativeChild(child,prior,access.enrollment.participantPseudonym,binding)
          const draft=readDevelopmentDraft(child,prior), a=draft.assignment
          if (a.wave!=='T1' || a.enrollmentId!==enrollmentId || a.caseId!==caseId || a.condition!==condition || a.contentHash!==lesson.contentHash)
            return conflict('MANIFEST_CONFLICT','历史学习证据与原分派不一致')
          previous={...a,startedAt:child.startedAt.toISOString(),endedAt:endedAt(lesson,draft)}
          t1NativeId=child.id
        }
      }
    }
    const visit=rows.find(r=>r.wave===wave && r.sessionKey===caseId)
    const eligible=wave==='T1' || Boolean(previous)
    const state=!eligible?'UNASSIGNED':visit?.state==='INVALIDATED'?'INVALIDATED':visit?.submittedAt?'SUBMITTED':visit?'IN_PROGRESS':
      !core || core.state==='INVALIDATED' || (wave==='T1' && !core.submittedAt)?'CORE_PENDING':
      access.study.status!=='ACTIVE'?'STUDY_CLOSED':priorPending?'PRIOR_CASE_PENDING':'AVAILABLE'
    entries.push({caseId,condition,state,attemptId:visit?.id??null,contentHash:lesson.contentHash,t1NativeId,previous})
    if (eligible && !visit?.submittedAt && visit?.state!=='INVALIDATED') priorPending=true
  }
  return {wave,core,entries}
}
export async function readDevelopmentSchedule(db:PrismaClient,request:ActorProof & {enrollmentId:string;wave:string},provider:DeliveryProvider) {
  return db.$transaction(async tx=>{
    const access=await participantAttemptAccess(tx,request.enrollmentId,request)
    const {wave,core,entries}=await schedule(tx,access,request.wave,provider)
    const recommendedStart=wave==='T1'?core?.submittedAt:null
    await verifyAttemptExpiry(tx,access)
    return {data:{wave,coreAttemptId:core?.id??null,recommendedFrom:recommendedStart?.toISOString()??null,
      recommendedUntil:recommendedStart?new Date(+recommendedStart+7*86400000).toISOString():null,
      cases:entries.map(({caseId,condition,state,attemptId})=>({caseId,condition,state,attemptId}))}}
  })
}
export async function createDevelopmentAppointment(tx:Tx,access:Access,requested:string,caseId:string,provider:DeliveryProvider) {
  const {wave,core,entries}=await schedule(tx,access,requested,provider)
  const entry=entries.find(e=>e.caseId===caseId)
  if (!entry || entry.state==='UNASSIGNED') return conflict('LESSON_UNASSIGNED','本案例未分派')
  if (!core || entry.state!=='AVAILABLE') return conflict(entry.state,'当前不能开始此学习预约')
  const id=randomUUID(), base={attemptId:id,enrollmentId:access.enrollment.id,attemptEpoch:core.attemptEpoch,caseId,condition:entry.condition,contentHash:entry.contentHash}
  const development=developmentAssignment.parse(wave==='T1'?{...base,wave}:{...base,wave,t1Start:entry.previous})
  const coreWindow=z.object({resumeUntil:z.string().nullable()}).parse(core.windowSnapshot)
  const deadlines=[access.scopeExpiry,access.profileExpiry,...(wave==='T2'?[coreWindow.resumeUntil]:[])]
    .filter((s):s is string=>typeof s==='string').sort(compareTeacherInstants)
  return tx.teacherAttempt.create({data:{id,sessionKey:caseId,coreAttemptId:core.id,t1NativeId:entry.t1NativeId,wave,
    enrollmentId:core.enrollmentId,studyId:core.studyId,manifestId:core.manifestId,attemptEpoch:core.attemptEpoch,moduleOrder:[caseId],
    startedAt:(await tx.$queryRaw<{at:Date}[]>`SELECT clock_timestamp() AS at`)[0].at,windowSnapshot:{development,resumeUntil:deadlines[0]??null}}})
}
