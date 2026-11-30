import { randomUUID } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import { encryptUnifiedRuntimePayload } from '../assessment-runtime/security'
import { encryptFrozenSituationalRuntimeSnapshot, freezeSituationalRuntimeAtAttemptStart } from '../assessment-runtime/situational-runtime-snapshot'
import { getAssessmentOperationalHold } from '../assessment-governance/operational-hold'
import { deliveryFor, loadAttempt, type DeliveryProvider } from './attempt-delivery'
import { allowTeacherResume } from './attempt-start'
import { verifyAttemptExpiry, type ActorProof } from './attempt-access'
import { teacherDraftForRecovery } from './native-recovery'
import { priorEndAtPresentation } from './development-appointment'
import { developmentAssignment } from './learning-c'
import { advanceDevelopment, developmentInput, developmentItem, type DevelopmentDraft } from './development-draft'
import { advanceWrittenDraft, writtenInput, writtenItem, type WrittenDraft } from './written-draft'
import { advanceSelfReportDraft, selfReportInput, selfReportItem, type SelfReportDraft } from './self-report-draft'
import { advanceLearningDraft, learningInput, learningItem, type LearningDraft } from './learning-draft'
import { advanceDynamicDraft, dynamicInput, dynamicItem, type DynamicDraft } from './dynamic-draft'
import { advanceFixedDraft, assertRevisableDraftCapacity, fixedDraftInput, fixedFormalItem } from './native-fixed-draft'
import { FrozenFrameReadError } from './storyboard-asset'
import { advanceStoryboardDraft, storyboardInput, storyboardItem, type NativeStoryboard, type StoryboardDraft, type VerifiedAssetFailure } from './storyboard-native'
import { nativeIdentitySelect, teacherNativeDigest, teacherNativeLaunch, teacherNativeSubject, verifyLaunchContext, type TeacherNativeDraft } from './native-host'
import { assertTeacherEnrollmentNotErased } from './withdrawal-index'
import { StudyCommandError } from './study-service'

type Target=ActorProof & {attemptId:string;moduleId:string}
type Write=Target & {key:string;matchRevision?:number;token?:string}
const ackInput=z.object({revision:z.number().int().positive(),pageId:z.string().min(1).max(256),instructionConfirm:z.literal('ACKNOWLEDGED')}).strict()
const conflict=(code:string,message:string):never=>{throw new StudyCommandError(409,code,message)}
const checkRevision=(supplied:number,expected:number,match?:number)=>{
  if (supplied!==expected || (match!==undefined && match!==expected))
    throw new StudyCommandError(409,'REVISION_CONFLICT','当前版本已更新',[{path:'revision',currentRevision:expected}])
}
type Progress={revision:number;data:{nativeAttemptId:string;nativeDraftRevision:number;currentNodeKey:string;savedAt:string}}
const startReceipt=z.object({childId:z.uuid(),expires:z.number().int().positive(),revision:z.number().int().positive()})

export async function teacherNativeCommand(db:PrismaClient,request:Write,op:'start'|'save',body:unknown,provider:DeliveryProvider) {
  const key=z.uuid().parse(request.key).toLowerCase()
  return db.$transaction(async tx=>{
    const ctx=await loadAttempt(tx,request)
    const {attempt,access}=ctx,{enrollment,actorId}=access
    await assertTeacherEnrollmentNotErased(tx,enrollment.projectId,enrollment.studyId,enrollment.existingIdentityRef,key)
    const current=await deliveryFor(tx,ctx,request.moduleId,provider)
    const {fixed,storyboard,dynamic,learning,selfReport,written,development}=current.slot
    const definition=fixed?.definition??storyboard?.definition??dynamic?.definition??learning?.definition??selfReport?.definition??written?.definition??development?.native.definition
    if (!definition) return conflict('NATIVE_DELIVERY_PENDING','此模块的正式投放尚未接通')
    if (op==='save') {
      if (!current.child) return conflict('NATIVE_NOT_STARTED','请先完成模块的开始确认')
      verifyLaunchContext(current.child,request.token)
    }
    if (op==='save' && (fixed?.source.scenario==='A' || learning || selfReport?.moduleId==='A-REFLECTION') && z.object({status:z.literal('TIMEOUT')}).safeParse(body).success)
      throw new StudyCommandError(422,'ONLINE_TIMEOUT_NOT_SUPPORTED','在线作答可暂停恢复，不能写入超时答案')
    const command=op==='start'?{kind:'start' as const,input:ackInput.parse(body)}:development?{kind:'development' as const,input:developmentInput.parse(body)}:written?
      {kind:'written' as const,input:writtenInput.parse(body)}:selfReport?
      {kind:'selfReport' as const,input:selfReportInput.parse(body)}:learning?
      {kind:'learning' as const,input:learningInput.parse(body)}:dynamic?
      {kind:'dynamic' as const,input:dynamicInput.parse(body)}:storyboard?
      {kind:'storyboard' as const,input:storyboardInput.parse(body)}:{kind:'fixed' as const,input:fixedDraftInput.parse(body)}
    const {input}=command
    const requestHash=teacherNativeDigest(canonicalHash({op:'teacher-native-'+op,attempt:attempt.id,moduleId:request.moduleId,input,match:request.matchRevision??null}))
    const prior=await tx.teacherStudyCommand.findUnique({where:{actorId_idempotencyKey:{actorId,idempotencyKey:key}}})
    if (prior) {
      if (prior.requestHash!==requestHash) return conflict('IDEMPOTENCY_CONFLICT','请求键已用于不同操作')
      if (access.study.status==='CLOSED') await allowTeacherResume(tx,access,attempt)
      await verifyAttemptExpiry(tx,access)
      if (op==='save') return prior.result as Progress
      const receipt=startReceipt.parse(prior.result)
      if (current.child?.id!==receipt.childId) return conflict('NATIVE_BINDING_CONFLICT','原生启动记录不可用')
      return {revision:receipt.revision,data:teacherNativeLaunch(current.child,receipt.expires)}
    }
    let result,receipt
    if (command.kind==='start') {
      const input=command.input
      checkRevision(input.revision,attempt.revision,request.matchRevision)
      if (input.pageId!==request.moduleId+'-ENTRY' || (!current.child && current.page)) return conflict('STAGE_LOCKED','请先完成当前练习并确认本模块说明')
      let child=current.child
      let parentRevision=attempt.revision
      if (!child) {
        const s=current.slot
        if (getAssessmentOperationalHold({family:'SITUATIONAL',key:s.instrumentKey,version:s.instrumentVersion}))
          return conflict('OPERATIONAL_HOLD','本模块已暂停新作答')
        const [clock]=await tx.$queryRaw<{at:Date}[]>`SELECT clock_timestamp() AS at`
        const clockAt=clock.at,at=clockAt.toISOString()
        const snapshot=freezeSituationalRuntimeAtAttemptStart({instrumentKey:s.instrumentKey,instrumentVersion:s.instrumentVersion,definition,frozenAt:clockAt})
        if (snapshot.definitionHash!==s.definitionHash || snapshot.compiledRuntimeHash!==s.compiledRuntimeHash)
          return conflict('MANIFEST_CONFLICT','原生快照与发布清单不一致')
        const id=randomUUID()
        const identity={childId:id,definitionHash:s.definitionHash,epoch:attempt.attemptEpoch,acknowledgedAt:at,entryResponse:'ACKNOWLEDGED' as const}
        const initial={...identity,index:0,items:{}}
        const draft:TeacherNativeDraft|StoryboardDraft|DynamicDraft|LearningDraft|SelfReportDraft|WrittenDraft|DevelopmentDraft=development?
          {...identity,version:8,moduleId:development.caseId,assignment:z.object({development:developmentAssignment}).parse(attempt.windowSnapshot).development,records:[],pending:null}:written?
          {...identity,version:6,moduleId:written.moduleId,steps:[],pending:null}:selfReport?
          (selfReport.moduleId==='C-RESOURCES'?{...initial,version:7,moduleId:'C-RESOURCES'}:
            {...initial,version:5,moduleId:'A-REFLECTION',selectedTopics:[],topicsPresentedAt:null,topicsConfirmedAt:null}):learning?{...identity,version:4,moduleId:'A-LEARNING',steps:[],pending:null}:
          dynamic?{...identity,version:3,moduleId:'B-DYN',steps:[],pending:null}:storyboard?{...initial,version:2,moduleId:'B-OBS'}:{...initial,version:1,moduleId:request.moduleId,history:[]}
        child=await tx.situationalAttempt.create({data:{id,teacherAttemptId:attempt.id,teacherModuleId:request.moduleId,teacherDraftRevision:1,
          teacherDraftCipher:encryptUnifiedRuntimePayload(draft),participantKey:teacherNativeSubject(enrollment.participantPseudonym),attemptNo:1,
          attemptEpoch:attempt.attemptEpoch,deliveryMode:'FINAL_ONLY',runtimeGeneration:'UNIFIED_V1',status:'IN_PROGRESS',startedAt:clockAt,
          instrumentKey:s.instrumentKey,instrumentVersion:s.instrumentVersion,definitionHash:snapshot.definitionHash,compiledRuntimeHash:snapshot.compiledRuntimeHash,
          scorerKey:snapshot.scorerKey,scoringVersion:snapshot.scoringVersion,frozenAt:clockAt,runtimeSnapshotEncrypted:encryptFrozenSituationalRuntimeSnapshot(snapshot)},
          select:{...nativeIdentitySelect,teacherDraftCipher:true}})
        parentRevision=(await tx.teacherAttempt.update({where:{id:attempt.id,revision:attempt.revision},data:{state:'IN_PROGRESS',revision:{increment:1}},select:{revision:true}})).revision
      }
      const expires=Math.floor(Date.now()/1000)+300
      receipt={childId:child.id,expires,revision:parentRevision}
      result={revision:parentRevision,data:teacherNativeLaunch(child,expires)}
    } else {
      const {child,nativeDraft:draft}=current
      if (!child || !draft || child.status!=='IN_PROGRESS') return conflict('STAGE_LOCKED','本模块当前不接受草稿')
      checkRevision(input.revision,child.teacherDraftRevision!,request.matchRevision)
      const [clock]=await tx.$queryRaw<{at:Date}[]>`SELECT clock_timestamp() AS at`
      const savedAt=clock.at.toISOString()
      if (draft.version===1 && fixed?.source.scenario!=='B' && draft.history.length>=4096) return conflict('NATIVE_EVENT_LIMIT','本次原生作答已达到事件记录上限')
      let nextNode:string
      if (command.kind==='development' && development && draft.version===8) {
        const observing=draft.assignment.wave==='T2' && (command.input.action==='PRESENTED' || command.input.action==='REPORT_DISPLAY_FAILURE')
        const priorEnd=observing?await priorEndAtPresentation(tx,attempt,development):undefined
        advanceDevelopment(development,draft,command.input,savedAt,priorEnd)
        nextNode=developmentItem(development,draft).itemId
      } else if (command.kind==='written' && written && draft.version===6) {
        advanceWrittenDraft(written,draft,command.input,savedAt)
        nextNode=writtenItem(written,draft).itemId
      } else if (command.kind==='selfReport' && selfReport && (draft.version===5 || draft.version===7)) {
        advanceSelfReportDraft(selfReport,draft,command.input,savedAt)
        nextNode=selfReportItem(selfReport,draft).itemId
      } else if (command.kind==='learning' && learning && draft.version===4) {
        advanceLearningDraft(learning,draft,command.input,savedAt)
        nextNode=learningItem(learning,draft).itemId
      } else if (command.kind==='dynamic' && dynamic && draft.version===3) {
        advanceDynamicDraft(dynamic,draft,command.input,savedAt)
        const item=dynamicItem(dynamic,draft)
        nextNode=item.currentStage==='END'?item.itemId:item.currentStage
      } else if (command.kind==='storyboard' && storyboard && draft.version===2) {
        let failure:VerifiedAssetFailure|undefined
        if (command.input.action==='CONFIRM_ASSET_FAILURE') {
          const {nodeKey,frameId}=command.input
          if (draft.items[nodeKey]?.renderMode!=='STORYBOARD_SVG') return conflict('TECHNICAL_EVIDENCE_REQUIRED','请先记录当前课堂图稿的呈现方式')
          try {currentFrameBytes(ctx,storyboard,draft,child.compiledRuntimeHash,nodeKey,frameId)}
          catch (error) {
            if (!(error instanceof FrozenFrameReadError)) throw error
            failure={eventRef:randomUUID(),source:'SERVER_ASSET_CHECK',causeCode:error.causeCode,frameId,at:savedAt}
          }
          if (!failure) return conflict('FRAME_AVAILABLE','当前冻结图稿可读取，可重试或切换文本模式')
        }
        advanceStoryboardDraft(storyboard,draft,command.input,savedAt,failure)
        nextNode=storyboardItem(storyboard,draft,attempt.id).itemId
      } else if (command.kind==='fixed' && fixed && draft.version===1) {
        const input=command.input
        if (fixed.source.scenario==='B') assertRevisableDraftCapacity(fixed.source,draft,input.action)
        advanceFixedDraft(fixed.source,draft,input,savedAt)
        draft.history.push({at:savedAt,nodeKey:input.nodeKey,action:input.action,...('optionId' in input?{optionId:input.optionId}:{}),
          ...('value' in input?{value:input.value}:{})})
        nextNode=fixedFormalItem(fixed.source,draft).itemId
      } else return conflict('NATIVE_BINDING_CONFLICT','草稿与原生模块不一致')
      const updated=await tx.situationalAttempt.update({where:{id:child.id,teacherDraftRevision:input.revision,status:'IN_PROGRESS'},
        data:{teacherDraftCipher:encryptUnifiedRuntimePayload(draft),teacherDraftRevision:{increment:1}},select:{teacherDraftRevision:true}})
      const row=await tx.teacherAttempt.update({where:{id:attempt.id,revision:attempt.revision},data:{revision:{increment:1}},select:{revision:true}})
      result={revision:row.revision,data:{nativeAttemptId:child.id,nativeDraftRevision:updated.teacherDraftRevision!,
        currentNodeKey:nextNode,savedAt,...(draft.version===6?{draftHash:teacherNativeDigest(canonicalHash(draft))}:{})}}
      receipt=result
    }
    await tx.teacherStudyCommand.create({data:{id:randomUUID(),studyId:enrollment.studyId,actorId,idempotencyKey:key,requestHash,result:receipt}})
    if (access.study.status==='CLOSED') await allowTeacherResume(tx,access,attempt)
    await verifyAttemptExpiry(tx,access)
    return result
  })
}

function currentFrameBytes(ctx:Awaited<ReturnType<typeof loadAttempt>>,source:NativeStoryboard,draft:StoryboardDraft,compiledRuntimeHash:string,itemId:string,frameId:string) {
  const board=source.boards[draft.index]
  if (!board || board.itemId!==itemId || !board.stimulus.frames.some(f=>f.frameId===frameId))
    throw new StudyCommandError(404,'FRAME_UNAVAILABLE','当前没有此图稿')
  const {attempt,access}=ctx
  const identity={studyId:attempt.studyId,attemptId:attempt.id,attemptEpoch:attempt.attemptEpoch,moduleId:'B-OBS' as const,
    compiledRuntimeHash,itemId:board.itemId}
  const actor=access.enrollment.existingIdentityRef
  return source.assets.readFrame(actor,{...identity,subjectUserId:actor},identity,frameId)
}

export async function readTeacherStoryboardFrame(db:PrismaClient,request:Target & {token?:string;itemId:string;frameId:string},provider:DeliveryProvider) {
  return db.$transaction(async tx=>{
    const ctx=await loadAttempt(tx,request)
    const {child,boardDraft,slot}=await deliveryFor(tx,ctx,request.moduleId,provider)
    if (!child || !boardDraft || !slot.storyboard) throw new StudyCommandError(404,'FRAME_UNAVAILABLE','当前没有此图稿')
    verifyLaunchContext(child,request.token)
    let frame
    try {frame=currentFrameBytes(ctx,slot.storyboard,boardDraft,child.compiledRuntimeHash,request.itemId,request.frameId)}
    catch (error) {
      if (error instanceof FrozenFrameReadError) throw new StudyCommandError(503,'FROZEN_ASSET_UNAVAILABLE','冻结图稿暂不可用')
      throw error
    }
    if (ctx.access.study.status==='CLOSED') await allowTeacherResume(tx,ctx.access,ctx.attempt)
    await verifyAttemptExpiry(tx,ctx.access)
    return frame
  })
}

export async function readTeacherNativeDraft(db:PrismaClient,request:Target & {token?:string},provider:DeliveryProvider) {
  return db.$transaction(async tx=>{
    const ctx=await loadAttempt(tx,request)
    const current=await deliveryFor(tx,ctx,request.moduleId,provider)
    const {child}=current
    if (!child || !current.nativeDraft) return conflict('NATIVE_NOT_STARTED','当前模块没有原生草稿')
    verifyLaunchContext(child,request.token)
    const data=teacherDraftForRecovery(current,child)
    if (ctx.access.study.status==='CLOSED') await allowTeacherResume(tx,ctx.access,ctx.attempt)
    await verifyAttemptExpiry(tx,ctx.access)
    return {revision:ctx.attempt.revision,data}
  })
}
