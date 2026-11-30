import { randomUUID } from 'node:crypto'
import { Prisma, type PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import { decryptFrozenSituationalRuntimeSnapshot } from '../assessment-runtime/situational-runtime-snapshot'
import { prepareSituationalFinalSubmission, deriveSituationalFinalFacts, commitPreparedSituationalFinal } from '../situational/situational-final-submit.service'
import { SITUATIONAL_ATTEMPT_SELECT, assertRowMatchesSnapshot } from '../situational/situational-runtime.service'
import { InstrumentFinalSubmitError } from '../../services/instrumentFinalSubmit'
import { withUnitSubmitAdmission } from '../../services/unitSubmitAdmission'
import { verifyAttemptExpiry, type ActorProof } from './attempt-access'
import { loadAttempt, type DeliveryProvider } from './attempt-delivery'
import { allowTeacherResume } from './attempt-start'
import { readDevelopmentDraft, developmentEvidence } from './development-draft'
import { readWrittenDraft, writtenFinal } from './written-draft'
import { selfReportEvidence, readSelfReportDraft } from './self-report-draft'
import { learningFinal, readLearningDraft } from './learning-draft'
import { dynamicFinal, readDynamicDraft } from './dynamic-draft'
import { revisableChoiceFormFinal } from './revisable-choice-final'
import { lockedChoiceFormFinal } from './fixed-form-final'
import { moduleSubmitInput, reconcileTeacherFinal } from './module-native-evidence'
import { readStoryboardDraft } from './storyboard-native'
import { storyboardFinal } from './storyboard-final'
import { acceptedModuleReceipts, currentOnlineModule } from './module-receipts'
import { readFixedDraft } from './native-fixed-draft'
import { nativeIdentitySelect, teacherNativeDigest, verifyNativeChild } from './native-host'
import { StudyCommandError } from './study-service'
import { assertTeacherEnrollmentNotErased } from './withdrawal-index'

type Request=ActorProof & {attemptId:string;moduleId:string;key:string;matchRevision?:number}
type Result={revision:number;data:{receipt:{protocol:'SITUATIONAL_NATIVE_V1';attemptId:string;submissionId:string;payloadHash:string};moduleStatus:'SUBMITTED';reportStatus:string}}
const conflict=(code:string,message:string):never=>{throw new StudyCommandError(409,code,message)}

async function submit(db:PrismaClient,request:Request,body:unknown,provider:DeliveryProvider) {
  const input=moduleSubmitInput.parse(body),key=z.uuid().parse(request.key).toLowerCase()
  const requestHash=()=>teacherNativeDigest(canonicalHash({operation:'submitModule',attemptId:request.attemptId,moduleId:request.moduleId,input,match:request.matchRevision??null}))
  async function admit(tx:Prisma.TransactionClient) {
    const ctx=await loadAttempt(tx,request,'INCLUDE_SUBMITTED')
    const {attempt,manifest,access}=ctx,{enrollment,actorId}=access
    await assertTeacherEnrollmentNotErased(tx,enrollment.projectId,enrollment.studyId,enrollment.existingIdentityRef,key)
    const binding=manifest.moduleBindings.find(b=>b.moduleId===request.moduleId)
    if (!binding || binding.kind!=='PARTICIPANT_RUNTIME' || !attempt.moduleOrder.includes(binding.moduleId)) throw new StudyCommandError(403,'SCOPE_DENIED','未分配此作答模块')
    const command=await tx.teacherStudyCommand.findUnique({where:{actorId_idempotencyKey:{actorId,idempotencyKey:key}}})
    const hash=requestHash()
    if (command && command.requestHash!==hash) return conflict('IDEMPOTENCY_CONFLICT','请求键已用于另一操作')
    const receipts=await acceptedModuleReceipts(tx,attempt), receipt=receipts.get(request.moduleId)
    if (attempt.submittedAt && !receipt) return conflict('STAGE_LOCKED','本访次已结束')
    if (command && !receipt) return conflict('NATIVE_RECEIPT_CONFLICT','原生回执不可用')
    if (!receipt && currentOnlineModule(manifest,attempt.moduleOrder,receipts)!==request.moduleId) return conflict('MODULE_LOCKED','此模块尚未开放')
    const child=await tx.situationalAttempt.findUnique({where:{teacherAttemptId_teacherModuleId_attemptEpoch:{teacherAttemptId:attempt.id,
      teacherModuleId:request.moduleId,attemptEpoch:attempt.attemptEpoch}},select:{...SITUATIONAL_ATTEMPT_SELECT,...nativeIdentitySelect,teacherDraftCipher:true}})
    if (!child) return conflict('NATIVE_NOT_STARTED','请先完成模块的开始确认')
    verifyNativeChild(child,attempt,enrollment.participantPseudonym,binding)
    if ((child.status==='COMPLETED')!==Boolean(receipt) || (receipt && receipt.nativeAttemptId!==child.id)) return conflict('NATIVE_RECEIPT_CONFLICT','原生回执与模块不一致')
    if (child.teacherDraftRevision!==input.expectedModuleRevision || (request.matchRevision!==undefined && request.matchRevision!==child.teacherDraftRevision))
      throw new StudyCommandError(409,'REVISION_CONFLICT','请恢复当前模块的最新草稿',[{path:'expectedModuleRevision',currentRevision:child.teacherDraftRevision!}])
    return {ctx,child,binding,receipt,command,hash}
  }
  const initial=await db.$transaction(admit)
  const {child,ctx:{manifest}}=initial
  const catalog=provider(manifest.scenario), slot=catalog.slots.get(request.moduleId)
  if (catalog.bankHash!==manifest.bankHash || catalog.bankId!==manifest.bankId || !slot ||
      slot.compiledRuntimeHash!==child.compiledRuntimeHash || slot.definitionHash!==child.definitionHash) return conflict('MANIFEST_CONFLICT','原生答卷与发布清单不一致')
  const snapshot=decryptFrozenSituationalRuntimeSnapshot(child.runtimeSnapshotEncrypted)
  assertRowMatchesSnapshot(child,snapshot)
  const choiceFinal=slot.fixed?.source.scenario==='B'?revisableChoiceFormFinal:lockedChoiceFormFinal
  const final=slot.development?reconcileTeacherFinal(input.nativeFinal,developmentEvidence(slot.development,readDevelopmentDraft(child,initial.ctx.attempt))):slot.written?writtenFinal(slot.written,readWrittenDraft(child),input.nativeFinal):slot.selfReport?reconcileTeacherFinal(input.nativeFinal,selfReportEvidence(slot.selfReport,readSelfReportDraft(child),input.nativeFinal)):slot.learning?learningFinal(slot.learning,readLearningDraft(child),input.nativeFinal):slot.dynamic?dynamicFinal(slot.dynamic,readDynamicDraft(child),input.nativeFinal):slot.storyboard?storyboardFinal(slot.storyboard,readStoryboardDraft(child),snapshot,input.nativeFinal):
    slot.fixed?choiceFinal(slot.fixed.source,readFixedDraft(child),snapshot,input.nativeFinal):conflict('NATIVE_SUBMISSION_PENDING','本模块尚未接入原生交卷')
  const dto={...final,attemptId:child.id}
  const prepared=prepareSituationalFinalSubmission(dto,{row:child,snapshot})
  const derived=initial.receipt?null:deriveSituationalFinalFacts(prepared,'SITUATIONAL_ATTEMPT')
  return db.$transaction(async tx=>{
    const {ctx,child:current,receipt,command,hash}=await admit(tx)
    const {access,attempt}=ctx
    if (current.id!==child.id || current.teacherDraftRevision!==child.teacherDraftRevision) return conflict('REVISION_CONFLICT','原生草稿已变化')
    const nativeReceipt={protocol:'SITUATIONAL_NATIVE_V1' as const,attemptId:child.id,submissionId:prepared.submissionId,payloadHash:prepared.payloadHash}
    let revision=attempt.revision
    if (receipt) {
      if (receipt.nativeSubmissionId!==prepared.submissionId || receipt.nativePayloadHash!==prepared.payloadHash) return conflict('NATIVE_RECEIPT_CONFLICT','该模块已有其他交卷回执')
    } else {
      if (!derived) return conflict('NATIVE_RECEIPT_CONFLICT','原生回执在提交期间发生变化')
      await commitPreparedSituationalFinal(tx,dto,prepared,derived,{kind:'TEACHER',
        assertLockedAuthority:row=>{
          if (row.id!==current.id || row.teacherAttemptId!==attempt.id || row.teacherModuleId!==request.moduleId ||
              row.participantKey!==current.participantKey || row.attemptEpoch!==attempt.attemptEpoch) return conflict('NATIVE_BINDING_CONFLICT','原生宿主不一致')
        },
        assertReplayAdmission:replay=>{if (replay) return conflict('NATIVE_RECEIPT_CONFLICT','缺少原生交卷回执')},
        persistProjection:async transaction=>{
          await transaction.teacherModuleReceipt.create({data:{id:randomUUID(),teacherAttemptId:attempt.id,moduleId:request.moduleId,
            nativeAttemptId:child.id,nativeSubmissionId:prepared.submissionId,nativePayloadHash:prepared.payloadHash,
            definitionHash:child.definitionHash,compiledRuntimeHash:child.compiledRuntimeHash,scoringVersion:child.scoringVersion}})
        }})
      revision=(await tx.teacherAttempt.update({where:{id:attempt.id,revision:attempt.revision},
        data:{revision:{increment:1},navigation:Prisma.DbNull},select:{revision:true}})).revision
    }
    const result:Result={revision,data:{receipt:nativeReceipt,moduleStatus:'SUBMITTED',reportStatus:attempt.reportState}}
    if (!command) await tx.teacherStudyCommand.create({data:{id:randomUUID(),studyId:access.enrollment.studyId,actorId:access.actorId,
      idempotencyKey:key,requestHash:hash,result}})
    if (access.study.status==='CLOSED') await allowTeacherResume(tx,access,attempt)
    await verifyAttemptExpiry(tx,access)
    return command?command.result as Result:result
  })
}

export async function submitTeacherModule(db:PrismaClient,request:Request,body:unknown,provider:DeliveryProvider) {
  try {return await withUnitSubmitAdmission(()=>submit(db,request,body,provider))}
  catch (error) {
    if (error instanceof InstrumentFinalSubmitError) throw new StudyCommandError(error.statusCode,error.code,'原生交卷与当前作答或冻结版本不一致')
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code==='P2002') return conflict('NATIVE_RECEIPT_CONFLICT','提交标识已被使用')
    throw error
  }
}
