import { randomUUID } from 'node:crypto'
import { Prisma, type PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import { feedbackDeliveryProof, readWrittenDraft, writtenItem } from './written-draft'
import { selfReportItem, readSelfReportDraft } from './self-report-draft'
import { learningItem, readLearningDraft } from './learning-draft'
import { dynamicItem, readDynamicDraft } from './dynamic-draft'
import { fixedFormalItem, readFixedDraft } from './native-fixed-draft'
import { nativeIdentitySelect, verifyNativeChild } from './native-host'
import { attemptManifest } from './attempt-plan'
import { developmentDeliveryRef, developmentItem, readDevelopmentDraft } from './development-draft'
import { readStoryboardDraft, storyboardItem } from './storyboard-native'
import { acceptedModuleReceipts, currentOnlineModule } from './module-receipts'
import { allowTeacherResume } from './attempt-start'
import { denyAttempt, participantAttemptAccess, verifyAttemptExpiry, type ActorProof } from './attempt-access'
import { assertTeacherEnrollmentNotErased } from './withdrawal-index'
import { currentPractice, publicPracticeItem, savedPracticeState, verifyPracticeVersion, type PracticeCatalog } from './practice-delivery'
import { StudyCommandError } from './study-service'
import type { PracticeInteraction } from './practice'
import type { TeacherScenario } from './release.manifest'

type Tx=Prisma.TransactionClient
export type DeliveryProvider=(scenario:TeacherScenario)=>PracticeCatalog
type ParticipantRequest=ActorProof & {attemptId:string;moduleId:string}
const text=z.string().min(1).max(256)
const revision=z.number().int().positive()
const practiceSchema=z.object({action:z.enum(['CONFIRM_PAGE','REPEAT_PRACTICE']),revision,pageId:text}).strict()
const checkpointSchema=z.object({revision,currentModuleId:text,currentNodeKey:text,nativeDraftRevision:z.number().int().nonnegative()}).strict()
const conflict=(code:string,message:string):never=>{throw new StudyCommandError(409,code,message)}

export async function loadAttempt(tx:Tx,request:ActorProof & {attemptId:string;moduleId?:string},mode:'OPEN'|'INCLUDE_SUBMITTED'='OPEN') {
  const ref=await tx.teacherAttempt.findUnique({where:{id:request.attemptId},select:{enrollmentId:true}})
  if (!ref) return denyAttempt()
  const access=await participantAttemptAccess(tx,ref.enrollmentId,request)
  const attempt=await tx.teacherAttempt.findUniqueOrThrow({where:{id:request.attemptId}})
  await allowTeacherResume(tx,access,attempt)
  const sealed=mode==='INCLUDE_SUBMITTED' && attempt.submittedAt && ['SUBMITTED','SCORING_PENDING','REPORT_READY'].includes(attempt.state)
  if (!sealed && (attempt.submittedAt || !['CREATED','IN_PROGRESS'].includes(attempt.state))) return conflict('STAGE_LOCKED','本次作答当前不可继续')
  const manifest=attemptManifest.parse(access.manifest.payload)
  if (manifest.manifestId!==attempt.manifestId) return conflict('MANIFEST_CONFLICT','作答与冻结清单不一致')
  return {access,attempt,manifest}
}

export async function deliveryFor(tx:Tx,context:Awaited<ReturnType<typeof loadAttempt>>,moduleId:string,provider:DeliveryProvider) {
  const {attempt,manifest}=context
  const binding=manifest.moduleBindings.find(b=>b.moduleId===moduleId)
  if (!attempt.moduleOrder.includes(moduleId) || binding?.kind!=='PARTICIPANT_RUNTIME') return denyAttempt()
  const submitted=await acceptedModuleReceipts(tx,attempt)
  if (currentOnlineModule(manifest,attempt.moduleOrder,submitted)!==moduleId) return conflict('MODULE_LOCKED','此模块尚未开放')
  const catalog=provider(manifest.scenario)
  verifyPracticeVersion(manifest,context.access.manifest.publicationTerms,catalog.practice.contentHash)
  const child=await tx.situationalAttempt.findUnique({where:{teacherAttemptId_teacherModuleId_attemptEpoch:{teacherAttemptId:attempt.id,teacherModuleId:moduleId,attemptEpoch:attempt.attemptEpoch}},
    select:{...nativeIdentitySelect,teacherDraftCipher:true}})
  if (child) verifyNativeChild(child,attempt,context.access.enrollment.participantPseudonym,binding)
  const session={attemptId:attempt.id,attemptEpoch:attempt.attemptEpoch,formalStarted:child!==null}
  const state=savedPracticeState(attempt.practiceState,catalog.practice)
  const earlier=new Set<PracticeInteraction>()
  if (manifest.scenario==='C') {
    const peers=await tx.teacherAttempt.findMany({where:{enrollmentId:attempt.enrollmentId,manifestId:attempt.manifestId,
      id:{not:attempt.id},practiceState:{not:Prisma.DbNull}},select:{id:true,attemptEpoch:true,practiceState:true}})
    for (const peer of peers) {
      const records=savedPracticeState(peer.practiceState,catalog.practice)
      const known=catalog.practice.completedInteractions({attemptId:peer.id,attemptEpoch:peer.attemptEpoch,formalStarted:false},records.everCompleted)
      for (const kind of known) earlier.add(kind)
    }
  }
  const current=currentPractice(catalog,manifest,moduleId,attempt.moduleOrder,session,state,earlier)
  const boardDraft=child && current.slot.storyboard?readStoryboardDraft(child):null
  const pathDraft=child && current.slot.dynamic?readDynamicDraft(child):null
  const draft=child && current.slot.fixed?readFixedDraft(child):null
  const lessonDraft=child && current.slot.learning?readLearningDraft(child):null
  const selfReportDraft=child && current.slot.selfReport?readSelfReportDraft(child):null
  const writtenDraft=child && current.slot.written?readWrittenDraft(child):null
  const developmentDraft=child && current.slot.development?readDevelopmentDraft(child,attempt):null
  const item=developmentDraft && current.slot.development?developmentItem(current.slot.development,developmentDraft):writtenDraft && current.slot.written?writtenItem(current.slot.written,writtenDraft):selfReportDraft && current.slot.selfReport?selfReportItem(current.slot.selfReport,selfReportDraft):lessonDraft && current.slot.learning?learningItem(current.slot.learning,lessonDraft):pathDraft && current.slot.dynamic?dynamicItem(current.slot.dynamic,pathDraft):boardDraft && current.slot.storyboard?storyboardItem(current.slot.storyboard,boardDraft,attempt.id):
    draft?fixedFormalItem(current.slot.fixed?.source,draft):publicPracticeItem(moduleId,current.page,current.slot.development?(attempt.wave==='T1'?'本案例约 27 分钟，可暂停并恢复。':'本次为两项延迟任务，约 6 分钟。'):
      current.slot.selfReport?.entryGuidance??current.slot.written?.entryGuidance)
  const nativeDraft=developmentDraft??writtenDraft??selfReportDraft??lessonDraft??pathDraft??boardDraft??draft
  return {...current,session,state,practice:catalog.practice,item,child,draft,boardDraft,pathDraft,lessonDraft,selfReportDraft,writtenDraft,developmentDraft,nativeDraft,currentNodeKey:pathDraft && item.currentStage!=='END'?item.currentStage:item.itemId}
}

export async function readTeacherDelivery(db:PrismaClient,request:ParticipantRequest,provider:DeliveryProvider) {
  return db.$transaction(async tx=>{
    const ctx=await loadAttempt(tx,request)
    const {slot,item,child,writtenDraft,developmentDraft}=await deliveryFor(tx,ctx,request.moduleId,provider)
    if (ctx.access.study.status==='CLOSED') await allowTeacherResume(tx,ctx.access,ctx.attempt)
    await verifyAttemptExpiry(tx,ctx.access)
    const feedbackDelivery=writtenDraft && child && item.currentStage==='FEEDBACK'?
      feedbackDeliveryProof(writtenDraft,child.teacherDraftRevision!,item.itemId,item.unlockedTeachingText).deliveryRef:undefined
    const lessonDelivery=child && developmentDraft && slot.development && item.currentStage!=='END'?
      developmentDeliveryRef(developmentDraft,child.teacherDraftRevision!,developmentItem(slot.development,developmentDraft)):undefined
    return {feedbackDelivery,lessonDelivery,revision:ctx.attempt.revision,data:{attemptId:ctx.attempt.id,moduleId:request.moduleId,
      definitionHash:slot.definitionHash,compiledRuntimeHash:slot.compiledRuntimeHash,deliveryRevision:ctx.attempt.revision,items:[item]}}
  })
}

type CommandRequest=ActorProof & {attemptId:string;moduleId?:string;key:string;matchRevision?:number}
export async function saveTeacherNavigation(db:PrismaClient,request:CommandRequest,op:'practice'|'checkpoint',body:unknown,provider:DeliveryProvider) {
  const input=op==='practice'?practiceSchema.parse(body):checkpointSchema.parse(body)
  const moduleId='currentModuleId' in input ? input.currentModuleId : text.parse(request.moduleId)
  const key=z.uuid().parse(request.key).toLowerCase()
  return db.$transaction(async tx=>{
    const ctx=await loadAttempt(tx,{...request,moduleId})
    const {attempt,access}=ctx, {enrollment,actorId}=access
    await assertTeacherEnrollmentNotErased(tx,enrollment.projectId,enrollment.studyId,enrollment.existingIdentityRef,key)
    const requestHash=canonicalHash({op,attemptId:attempt.id,moduleId,input,matchRevision:request.matchRevision??null})
    const prior=await tx.teacherStudyCommand.findUnique({where:{actorId_idempotencyKey:{actorId,idempotencyKey:key}}})
    if (prior) {
      if (prior.requestHash!==requestHash) return conflict('IDEMPOTENCY_CONFLICT','请求键已用于其他操作')
      await verifyAttemptExpiry(tx,access)
      return prior.result as {revision:number;data:{revision:number;savedAt:string}}
    }
    if (input.revision!==attempt.revision || (request.matchRevision!==undefined && request.matchRevision!==attempt.revision))
      throw new StudyCommandError(409,'REVISION_CONFLICT','作答版本已更新',[{path:'revision',currentRevision:attempt.revision}])
    const current=await deliveryFor(tx,ctx,moduleId,provider)
    const nodeKey='currentNodeKey' in input ? input.currentNodeKey : input.pageId
    if (nodeKey!==current.currentNodeKey) return conflict('STAGE_LOCKED','仅可确认或暂存当前开放的页面')
    const [clock]=await tx.$queryRaw<{savedAt:Date}[]>`SELECT clock_timestamp() AS "savedAt"`
    const savedAt=clock.savedAt.toISOString()
    let update:Prisma.TeacherAttemptUpdateInput
    if ('currentNodeKey' in input) {
      if (input.nativeDraftRevision!==(current.child?.teacherDraftRevision??0)) return conflict('NATIVE_DRAFT_CONFLICT','原生草稿版本已变化')
      update={navigation:{moduleId,nodeKey,nativeDraftRevision:input.nativeDraftRevision,savedAt}}
    } else {
      if (current.child) return conflict('STAGE_LOCKED','本模块已开始正式作答')
      const {session,state,practice,next}=current
      if (input.action==='REPEAT_PRACTICE') {
        state.confirmed=[]
        state.completed=[]
        state.activeKind=null
        state.repeat=true
      } else {
        if (!next || !current.page) return conflict('STAGE_LOCKED','正式模块需要独立的开始确认')
        state.activeKind=next.kind
        state.confirmed.push(current.page.pageId)
        if (!practice.currentPage(next.kind,session,state.confirmed,state.completed)) {
          const receipt=practice.confirmCompletion(next.kind,session,state.confirmed,state.completed)
          state.completed.push(receipt)
          if (!state.everCompleted.includes(receipt)) state.everCompleted.push(receipt)
          state.activeKind=null
          state.confirmed=[]
        }
      }
      update={practiceState:state,navigation:Prisma.DbNull}
    }
    const updated=await tx.teacherAttempt.update({where:{id:attempt.id,revision:attempt.revision},data:{...update,revision:{increment:1}},select:{revision:true}})
    const result={revision:updated.revision,data:{revision:updated.revision,savedAt}}
    await tx.teacherStudyCommand.create({data:{id:randomUUID(),actorId,idempotencyKey:key,studyId:enrollment.studyId,requestHash,result}})
    if (access.study.status==='CLOSED') await allowTeacherResume(tx,access,attempt)
    await verifyAttemptExpiry(tx,access)
    return result
  })
}
