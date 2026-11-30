import type { CommittedEducationScale } from '../assessment-runtime/unified-aggregate-finalizer.service'
import { withSharedControlContext } from '../assessment-runtime/shared-control-records'
import { canStartLibraryCourseScale } from './scale-access'
import { assertTrainingScaleCollectionAllowed } from './scale-collection-guard'
import { assertTrainingChildSelected } from '../composite/training-variant-child-scope'
import { shouldReconcileTrainingParent } from '../composite/training-variant-markers'
import { loadScaleAnswers } from './scale-workflow.service'
import { Prisma } from '@prisma/client'
import { prisma } from '../../config/database'
import { encryptScaleAnswers, encryptScaleResult, readScaleAnswers, loadScaleAssessmentForResponse, scaleDefinitionFromRecord, scaleRunnerFromRecord, buildScaleResultForRecord } from './scale-workflow.service'
import { hashScaleDefinition, type ScaleDefinitionV2 } from './scale-definition'
import { missingRequiredScaleItemCodes, validateScaleAnswers, type ScaleAnswer } from './scale-scoring'
import { retainFrozenScaleAssessmentImages } from './scale-image.adapter'
import { readCompositeAttemptContext, readQuestionnaireAssessmentContext } from '../../services/assessmentContextService'
import {
  assertAttemptEpoch,
  assertDefinitionHash,
  assertFinalOnly,
  assertFinalSubmitStatus,
  assertCanonicalSubmissionPayloadSize,
  assertSubmissionReplay,
  prepareCanonicalSubmission,
  FINAL_SUBMISSION_MAX_BYTES,
  isInstrumentFinalSubmitError,
  InstrumentFinalSubmitError,
  validateSubmissionId,
} from '../../services/instrumentFinalSubmit'
import { measureRequestPhase, measureRequestPhaseSync } from '../../services/runtimeObservability'
import {
  refreshCompositeFinalOnlyProgress,
  withFinalOnlyCompletionTransaction,
} from '../../services/questionnaireProgressService'
import { submitUnifiedScaleAssessmentFinal, prepareUnifiedScaleFinalSubmission, prepareUnifiedScaleWrite, commitPreparedUnifiedScaleAssessmentFinal } from './unified-final-submit.service'
import { withUnitSubmitAdmission } from '../../services/unitSubmitAdmission'
import { UNIFIED_SCALE_CHILD_ADMISSION_SELECT, standaloneAdmissionPersistence, type ScaleAdmissionChildRow } from './scale-admission.service'
import { persistFrozenScaleRuntimeSnapshot, freezeScaleRuntimeAtAttemptStart } from '../assessment-runtime/runtime-snapshot'
import type { DeviceInputProvenanceV1 } from './device-input-provenance'

export type FinalScaleAnswerInput = {
  itemCode: string
  responseValue: string | number
  responseTimeMs?: number
  changeCount?: number
}

export type FinalScaleSubmitInput = {
  assessmentId: string
  submissionId: string
  attemptEpoch: number
  definitionHash: string
  contextSnapshotHash?: string | null
  itemTimings?:Record<string,unknown>
  deviceInputProvenance?: DeviceInputProvenanceV1
  answers: FinalScaleAnswerInput[]
  userId?: string | null
  questionnaireSessionId?: string
  compositeAttemptId?: string
  recoveryTokenHash?: string
}

export type ScaleFinalSubmitInternalContext = {
  compositeAttemptId: string | null
  attemptEpoch: number
}

type ScaleRecord = {
  id: string
  code: string
  name: string
  instrumentVersion: string
  instrumentClass: 'STANDARD' | 'CUSTOM_DESCRIPTIVE'
  definition: unknown
  definitionHash: string | null
}

const lockParent = async (tx: Prisma.TransactionClient, table: 'questionnaire_assessments' | 'composite_assessment_attempts', id: string) => {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM ${Prisma.raw(`"${table}"`)} WHERE "id" = ${id} FOR UPDATE
  `
  if (!rows[0]) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '父级测评记录不存在', 409)
}

const lockAssessment = async (tx: Prisma.TransactionClient, id: string) => {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "assessments" WHERE "id" = ${id} FOR UPDATE
  `
  if (!rows[0]) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '量表测评记录不存在', 404)
}

const normalizedAnswers = (definition: ScaleDefinitionV2, input: FinalScaleAnswerInput[]): ScaleAnswer[] => {
  const latest = new Map<string, ScaleAnswer>()
  input.forEach((answer) => {
    if (latest.has(answer.itemCode)) {
      throw new InstrumentFinalSubmitError('SUBMISSION_PAYLOAD_CONFLICT', `量表题目 ${answer.itemCode} 不能重复提交`, 400)
    }
    const normalized: ScaleAnswer = {
      itemCode: answer.itemCode,
      responseValue: answer.responseValue,
      ...(answer.responseTimeMs === undefined ? {} : { responseTimeMs: answer.responseTimeMs }),
      ...(answer.changeCount === undefined ? {} : { changeCount: answer.changeCount }),
    }
    latest.set(answer.itemCode, normalized)
  })
  validateScaleAnswers(definition, [...latest.values()])
  return definition.items.flatMap((item) => {
    const answer = latest.get(item.itemCode)
    return answer ? [answer] : []
  })
}

const assertPrincipal = (assessment: any, input: FinalScaleSubmitInput) => {
  if (input.userId && assessment.userId === input.userId) return
  if (input.questionnaireSessionId && assessment.questionnaireAssessment?.sessionId === input.questionnaireSessionId) {
    if (input.userId && assessment.questionnaireAssessment?.userId === input.userId) return
    if (!input.userId && input.recoveryTokenHash && assessment.questionnaireAssessment?.resumeTokenHash === input.recoveryTokenHash) return
  }
  if (input.compositeAttemptId && assessment.compositeAttemptId === input.compositeAttemptId) {
    if (!input.userId && input.recoveryTokenHash && assessment.compositeAttempt?.recoveryTokenHash === input.recoveryTokenHash) return
    if (input.userId && assessment.compositeAttempt?.userId === input.userId) return
  }
  throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '无权限操作此量表测评', 403)
}

const contextForAssessment = (assessment: any) => {
  if (assessment.questionnaireAssessment) return readQuestionnaireAssessmentContext(assessment.questionnaireAssessment)
  if (assessment.compositeAttempt) return readCompositeAttemptContext(assessment.compositeAttempt)
  return { context: null, hash: null, decryptError: false }
}

const parentStateInTransaction = async (
  tx: Prisma.TransactionClient,
  assessment: { questionnaireAssessmentId?: string | null; compositeAttemptId?: string | null },
) => {
  if (assessment.questionnaireAssessmentId) {
    return tx.questionnaireAssessment.findUnique({
      where: { id: assessment.questionnaireAssessmentId },
      select: {
        status: true,
        deliveryMode: true,
        attemptEpoch: true,
        contextSnapshotHash: true,
        questionnaire: {
          select: { formSections: { select: { contextSection: true, items: { select: { contextKey: true } } } } },
        },
      },
    })
  }
  if (assessment.compositeAttemptId) {
    return tx.compositeAssessmentAttempt.findUnique({
      where: { id: assessment.compositeAttemptId },
      select: {
        status: true,
        deliveryMode: true,
        attemptEpoch: true,
        contextSnapshotHash: true,
        compositeAssessment: {
          select: { formSections: { select: { contextSection: true, items: { select: { contextKey: true } } } } },
        },
      },
    })
  }
  return null
}

const hasContextSection = (parent: any): boolean => Boolean(
  parent?.formSections?.some((section: any) => (
    Boolean(section.contextSection) || section.items?.some((item: any) => Boolean(item.contextKey))
  )),
)

const parentProgressUpdate = async (tx: Prisma.TransactionClient, assessment: any) => {
  if (assessment.questionnaireAssessmentId && assessment.questionnaireAssessment) {
    const parent = await tx.questionnaireAssessment.findUnique({
      where: { id: assessment.questionnaireAssessmentId },
      select: {
        id: true,
        status: true,
        attemptEpoch: true,
        progress: true,
        completedScales: true,
        completedForms: true,
        questionnaire: { select: { questionnaireScales: { select: { scaleId: true } }, formSections: { select: { id: true } } } },
        scaleAssessments: { select: { scaleId: true, status: true, attemptEpoch: true } },
        formSectionAttempts: { select: { sectionId: true, status: true, attemptEpoch: true } },
      },
    })
    if (!parent) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '问卷测评记录不存在', 404)
    if (parent.status !== 'IN_PROGRESS') {
      return { parent: { parentId: parent.id, progress: parent.progress }, terminalCandidate: false }
    }
    const scaleIds = new Set(parent.questionnaire.questionnaireScales.map((item) => item.scaleId))
    const completedScales = new Set(parent.scaleAssessments
      .filter((child) => scaleIds.has(child.scaleId)
        && child.attemptEpoch === parent.attemptEpoch
        && child.status === 'COMPLETED')
      .map((child) => child.scaleId)).size
    const sectionIds = new Set(parent.questionnaire.formSections.map((section) => section.id))
    const completedForms = new Set(parent.formSectionAttempts
      .filter((attempt) => sectionIds.has(attempt.sectionId)
        && attempt.attemptEpoch === parent.attemptEpoch
        && attempt.status === 'COMPLETED')
      .map((attempt) => attempt.sectionId)).size
    const totalUnits = scaleIds.size + sectionIds.size
    const completedUnits = completedScales + completedForms
    await tx.questionnaireAssessment.update({
      where: { id: parent.id, status: 'IN_PROGRESS' },
      data: {
        completedScales,
        completedForms,
        progress: totalUnits === 0 ? 100 : Math.min(100, Math.round((completedUnits / totalUnits) * 100)),
      },
    })
    return {
      parent: {
        parentId: parent.id,
        progress: totalUnits === 0 ? 100 : Math.min(100, Math.round((completedUnits / totalUnits) * 100)),
      },
      terminalCandidate: totalUnits > 0 && completedUnits >= totalUnits,
    }
  }
  if (assessment.compositeAttemptId && assessment.compositeAttempt) {
    const progress = await refreshCompositeFinalOnlyProgress(tx, assessment.compositeAttemptId)
    return {
      parent: { parentId: progress.parentId, progress: progress.progress },
      terminalCandidate: progress.terminalCandidate,
    }
  }
  return null
}

const isEducationResourceParent = (parent: {
  assignmentRef?: string | null
  compositeAssessment?: { productKind?: string | null } | null
} | null | undefined): boolean => Boolean(
  parent?.assignmentRef || parent?.compositeAssessment?.productKind === 'ORGANIZATION_RESOURCE',
)

const finalizeLinkedParent = async (assessment: any, committedScale?: CommittedEducationScale): Promise<{ status?: string } | null> => {
  let finalized: { status?: string } | null = null
  if (assessment.compositeAttemptId) {
    const { finalizeCompositeAttemptIfReady } = await import('../composite/composite.service')
    finalized = (await (committedScale
      ? finalizeCompositeAttemptIfReady(assessment.compositeAttemptId, { committedScale })
      : finalizeCompositeAttemptIfReady(assessment.compositeAttemptId))) ?? null
  }
  if (assessment.questionnaireAssessmentId) {
    const { finalizeQuestionnaireAttemptIfReady } = await import('../../services/questionnaire-form-section.service')
    await finalizeQuestionnaireAttemptIfReady(assessment.questionnaireAssessmentId)
  }
  return finalized
}

const submitScaleAssessmentFinalImpl = async (input: FinalScaleSubmitInput, locatedChild?: ScaleAdmissionChildRow,
  receiptOnly = false) => {
  const submissionId = validateSubmissionId(input.submissionId)
  // Only the private Composite parent/item lookup supplies this request-local row.
  // Unified submission still performs its normal admission checks and locked reread.
  // PR-1: normalize null/undefined — questionnaire children have a null
  // compositeAttemptId while the input omits the field (undefined).
  if (locatedChild && (locatedChild.id !== input.assessmentId || (locatedChild.compositeAttemptId ?? null) !== (input.compositeAttemptId ?? null))) {
    throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '量表测评不属于当前作答', 403)
  }
  const child = locatedChild ?? await measureRequestPhase('final_submit_admission', () => prisma.assessment.findUnique({
    where: { id: input.assessmentId },
    select: UNIFIED_SCALE_CHILD_ADMISSION_SELECT,
  }))
  if (!child) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '量表测评记录不存在', 404)
  if (child.runtimeGeneration === 'UNIFIED_V1') {
    const data = receiptOnly
      ? await submitUnifiedScaleAssessmentFinal(input, child, undefined, undefined, true)
      : await submitUnifiedScaleAssessmentFinal(input, child)
    const shouldFinalize = Boolean(child.compositeAttemptId)
      && child.compositeAttempt?.status !== 'COMPLETED'
      && (isEducationResourceParent(child.compositeAttempt)
        || (!receiptOnly && shouldReconcileTrainingParent(child.compositeAttempt)))
    return {
      ...data,
      shouldFinalize,
      finalizeAssessment: shouldFinalize ? child : null,
      committedScale: data._committedScale,
      internalContext: {
        compositeAttemptId: child.compositeAttemptId ?? null,
        attemptEpoch: child.attemptEpoch,
      } satisfies ScaleFinalSubmitInternalContext,
    }
  }
  await assertTrainingChildSelected(child)
  if(input.itemTimings!==undefined)throw new InstrumentFinalSubmitError('SUBMISSION_PAYLOAD_CONFLICT','旧版投放未启用计时',400)
  const assessment = await measureRequestPhase('final_submit_admission', () => prisma.assessment.findUnique({
    where: { id: input.assessmentId },
    include: {
      scale: {
        select: { id: true, code: true, name: true, instrumentVersion: true, instrumentClass: true, standardSourceKind: true, definition: true, definitionHash: true },
      },
      questionnaireAssessment: {
        select: {
          id: true,
          userId: true,
          sessionId: true,
          resumeTokenHash: true,
          status: true,
          deliveryMode: true,
          attemptEpoch: true,
          completedScales: true,
          completedForms: true,
          contextSnapshotEncrypted: true,
          contextSnapshotHash: true,
          frozenActiveSlotSetEncrypted: true,
          frozenActiveSlotSetHash: true,
          questionnaire: { select: { questionnaireScales: { select: { id: true, scaleId: true, position: true } }, formSections: { select: { id: true, position: true, contextSection: true, items: { select: { contextKey: true } } } } } },
        },
      },
      compositeAttempt: {
        select: {
          id: true,
          userId: true,
          recoveryTokenHash: true,
          status: true,
          deliveryMode: true,
          attemptEpoch: true,
          completedItems: true,
          contextSnapshotEncrypted: true,
          contextSnapshotHash: true,
          frozenActiveSlotSetEncrypted: true,
          frozenActiveSlotSetHash: true,
          compositeAssessment: { select: { items: { select: { type: true } }, formSections: { select: { id: true, contextSection: true, items: { select: { contextKey: true } } } } } },
        },
      },
    },
  }))
  if (!assessment) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '量表测评记录不存在', 404)
  assertPrincipal(assessment, input)
  assertFinalOnly(assessment.deliveryMode)
  assertAttemptEpoch(assessment.attemptEpoch, input.attemptEpoch)
  assertFinalSubmitStatus(assessment.status, '量表测评')
  const parentAttempt = assessment.questionnaireAssessment ?? assessment.compositeAttempt
  if (parentAttempt) {
    assertFinalOnly(parentAttempt.deliveryMode)
    assertFinalSubmitStatus(parentAttempt.status, '上级测评')
    assertAttemptEpoch(parentAttempt.attemptEpoch, input.attemptEpoch)
    if (parentAttempt.status === 'COMPLETED' && assessment.status !== 'COMPLETED') {
      throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '上级测评已结束，请重启后重新作答', 409)
    }
  }
  const contextParent = assessment.questionnaireAssessment ?? assessment.compositeAttempt
  const contextHash = contextParent?.contextSnapshotHash ?? null
  if (hasContextSection(assessment.questionnaireAssessment?.questionnaire || assessment.compositeAttempt?.compositeAssessment) && contextHash === null) {
    throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '请先完成并提交人口学上下文区段', 409)
  }
  if ((input.contextSnapshotHash ?? null) !== contextHash) {
    throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '人口学上下文版本已变化，请重试', 409)
  }

  const definition = await measureRequestPhase('final_submit_definition_prepare', async () => scaleDefinitionFromRecord(assessment.scale))
  const actualDefinitionHash = hashScaleDefinition(definition)
  assertDefinitionHash(actualDefinitionHash, input.definitionHash)
  const answers = await measureRequestPhase('final_submit_payload_validation', async () => normalizedAnswers(definition, input.answers))
  const missingRequiredItems = missingRequiredScaleItemCodes(definition, answers)
  if (missingRequiredItems.length > 0) {
    throw new InstrumentFinalSubmitError('SUBMISSION_PAYLOAD_CONFLICT', `还有 ${missingRequiredItems.length} 道必答题未作答`, 409)
  }
  const storedProvenance = (await loadScaleAnswers(assessment.answers, assessment)).deviceInputProvenance
  const persistedProvenance = input.deviceInputProvenance ?? storedProvenance
  const payload = {
    answers,
    ...(input.deviceInputProvenance ? { deviceInputProvenance: input.deviceInputProvenance } : {}),
  }
  const canonical = measureRequestPhaseSync('final_submit_non_db_compute', () => (
    measureRequestPhaseSync('final_submit_serialization', () => (
      measureRequestPhaseSync('final_submit_payload_hash', () => prepareCanonicalSubmission(payload))
    ))
  ))
  assertCanonicalSubmissionPayloadSize(canonical, FINAL_SUBMISSION_MAX_BYTES.scale, '量表提交数据')
  const payloadHash = canonical.hash
  if (assessment.status === 'COMPLETED') {
    const replay = assertSubmissionReplay(assessment, submissionId, payloadHash)
    if (replay === 'replay') {
      return {
        submissionId,
        payloadHash,
        replayed: true,
        assessment: (await loadScaleAssessmentForResponse(assessment)),
        parent: null,
        shouldFinalize: true,
        finalizeAssessment: assessment,
        internalContext: {
          compositeAttemptId: assessment.compositeAttemptId ?? null,
          attemptEpoch: assessment.attemptEpoch,
        } satisfies ScaleFinalSubmitInternalContext,
      }
    }
  }
  const context = measureRequestPhaseSync('final_submit_context_read', () => contextForAssessment(assessment))
  if (context.decryptError) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '人口学上下文无法读取，请联系管理员', 500)
  const result = await measureRequestPhase('final_submit_scoring', () => buildScaleResultForRecord({
    scale: assessment.scale as ScaleRecord,
    answers,
    participantContext: context.context?.values,
    participantContextHash: context.hash,
  }))
  const { encryptedAnswers, encryptedResult } = await measureRequestPhase('final_submit_encryption', async () => ({
    encryptedAnswers: encryptScaleAnswers(answers, persistedProvenance),
    encryptedResult: encryptScaleResult(result),
  }))

  const committed = await withFinalOnlyCompletionTransaction(async (tx) => {
    await lockAssessment(tx, input.assessmentId)
    if (assessment.questionnaireAssessmentId) await lockParent(tx, 'questionnaire_assessments', assessment.questionnaireAssessmentId)
    if (assessment.compositeAttemptId) await lockParent(tx, 'composite_assessment_attempts', assessment.compositeAttemptId)
    const current = await tx.assessment.findUnique({
      where: { id: input.assessmentId },
      select: {
        id: true,
        userId: true,
        questionnaireAssessmentId: true,
        compositeAttemptId: true,
        status: true,
        deliveryMode: true,
        attemptEpoch: true,
        submissionId: true,
        submissionPayloadHash: true,
        answers: true,
        result: true,
        completedAt: true,
        totalTime: true,
        progress: true,
      },
    })
    if (!current) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '量表测评记录不存在', 404)
    assertFinalOnly(current.deliveryMode)
    assertAttemptEpoch(current.attemptEpoch, input.attemptEpoch)
    assertFinalSubmitStatus(current.status, '量表测评')
    const parentState = await parentStateInTransaction(tx, current)
    if ((current.questionnaireAssessmentId || current.compositeAttemptId) && !parentState) {
      throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '上级测评记录不存在', 404)
    }
    if (parentState) {
      assertFinalOnly(parentState.deliveryMode)
      assertFinalSubmitStatus(parentState.status, '上级测评')
      assertAttemptEpoch(parentState.attemptEpoch, input.attemptEpoch)
      if (parentState.status === 'COMPLETED' && current.status !== 'COMPLETED') {
        throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '上级测评已结束，请重启后重新作答', 409)
      }
    }
    const currentContextHash = parentState?.contextSnapshotHash ?? null
    const parentDefinition = parentState && 'questionnaire' in parentState
      ? parentState.questionnaire
      : parentState && 'compositeAssessment' in parentState
        ? parentState.compositeAssessment
        : null
    const requiresContext = hasContextSection(parentDefinition)
    if (requiresContext && currentContextHash === null) {
      throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '请先完成并提交人口学上下文区段', 409)
    }
    if ((input.contextSnapshotHash ?? null) !== currentContextHash) {
      throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '人口学上下文版本已变化，请重启后重新作答', 409)
    }
    const replay = assertSubmissionReplay(current, submissionId, payloadHash)
    if (replay === 'replay' && current.status === 'COMPLETED') {
      const parentProgress = await parentProgressUpdate(tx, assessment)
      return {
        assessment: (await loadScaleAssessmentForResponse(current, undefined, tx)),
        replay: true,
        parent: parentProgress?.parent ?? null,
        shouldFinalize: parentProgress?.terminalCandidate ?? false,
      }
    }
    if (current.status !== 'IN_PROGRESS') throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '量表测评已结束', 409)
    const completedAt = new Date()
    const totalTime = Math.max(0, completedAt.getTime() - new Date(assessment.startedAt).getTime())
    const updated = await tx.assessment.updateMany({
      where: { id: input.assessmentId, status: 'IN_PROGRESS', deliveryMode: 'FINAL_ONLY', attemptEpoch: input.attemptEpoch, submissionId: null },
      data: {
        status: 'COMPLETED',
        answers: encryptedAnswers,
        result: encryptedResult,
        progress: 100,
        completedAt,
        totalTime,
        submissionId,
        submissionPayloadHash: payloadHash,
        submissionCompletedAt: completedAt,
      },
    })
    if (updated.count !== 1) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '量表测评状态已变化，请重试', 409)
    const parentProgress = await parentProgressUpdate(tx, assessment)
    return {
      assessment: (await loadScaleAssessmentForResponse({
        ...current,
        status: 'COMPLETED',
        answers,
        result,
        deviceInputProvenance: persistedProvenance,
        progress: 100,
        completedAt,
        totalTime,
        submissionId,
        submissionPayloadHash: payloadHash,
        submissionCompletedAt: completedAt,
      }, undefined, tx)),
      replay: false,
      parent: parentProgress?.parent ?? null,
      shouldFinalize: parentProgress?.terminalCandidate ?? false,
    }
  })

  return {
    submissionId,
    payloadHash,
    replayed: committed.replay,
    assessment: committed.assessment,
    parent: committed.parent,
    shouldFinalize: committed.shouldFinalize,
    finalizeAssessment: assessment,
    internalContext: {
      compositeAttemptId: assessment.compositeAttemptId ?? null,
      attemptEpoch: assessment.attemptEpoch,
    } satisfies ScaleFinalSubmitInternalContext,
  }
}

/** UNIT gate covers persist/score only; parent aggregate runs after release. */
const finalizeParentAfterUnitSubmit = async <T>(result: T): Promise<Omit<T, 'shouldFinalize' | 'finalizeAssessment'>> => {
  const record = result as T & { shouldFinalize?: boolean; finalizeAssessment?: unknown; committedScale?: CommittedEducationScale }
  let finalizedParentStatus: string | undefined
  if (record?.shouldFinalize && record.finalizeAssessment) {
    const finalized = await measureRequestPhase('final_submit_parent_finalization', () => finalizeLinkedParent(record.finalizeAssessment, record.committedScale))
    finalizedParentStatus = finalized?.status
  }
  if (result && typeof result === 'object') {
    const { shouldFinalize: _s, finalizeAssessment: _f, committedScale: _c, ...rest } = record as any
    if (finalizedParentStatus) {
      Object.defineProperty(rest, '_finalizedParentStatus', { value: finalizedParentStatus })
    }
    return rest
  }
  return result as Omit<T, 'shouldFinalize' | 'finalizeAssessment'>
}

const splitScaleFinalContext = (result: any): {
  data: Record<string, any>
  internalContext: ScaleFinalSubmitInternalContext
} => {
  if (!result?.internalContext || !Number.isInteger(result.internalContext.attemptEpoch)) {
    throw new Error('Scale FINAL internal context is missing')
  }
  const { internalContext, ...data } = result
  return { data, internalContext }
}

const stripScaleFinalContext = (result: any) => splitScaleFinalContext(result).data

export const submitScaleAssessmentFinalWithContext = async (input: FinalScaleSubmitInput) => (
  splitScaleFinalContext(
    await finalizeParentAfterUnitSubmit(
      await withUnitSubmitAdmission(() => submitScaleAssessmentFinalImpl(input)),
    ),
  )
)

export const submitScaleAssessmentFinal = async (input: FinalScaleSubmitInput) => (
  (await submitScaleAssessmentFinalWithContext(input)).data
)

const questionnaireChild = async (scaleAssessmentId: string) => prisma.assessment.findUnique({
  where: { id: scaleAssessmentId },
  // PR-1: load the full admission select once so callers can pass this row as
  // `locatedChild` instead of re-reading the child inside the impl. The
  // questionnaireAssessment projection is kept for the ownership check.
  select: {
    ...UNIFIED_SCALE_CHILD_ADMISSION_SELECT,
    questionnaireAssessment: { select: { id: true, userId: true, sessionId: true, resumeTokenHash: true } },
  },
})

export const submitQuestionnaireScaleFinal = async (
  questionnaireAssessmentId: string,
  scaleAssessmentId: string,
  input: Omit<FinalScaleSubmitInput, 'assessmentId' | 'userId' | 'questionnaireSessionId' | 'compositeAttemptId'>,
  context: { userId: string },
) => {
  const result = await withUnitSubmitAdmission(async () => {
    const child = await questionnaireChild(scaleAssessmentId)
    if (!child || child.questionnaireAssessmentId !== questionnaireAssessmentId || child.questionnaireAssessment?.userId !== context.userId) {
      throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '量表测评不属于当前问卷', 403)
    }
    // PR-1: pass the already-loaded child so the impl does not re-read it.
    return submitScaleAssessmentFinalImpl({
      ...input,
      assessmentId: scaleAssessmentId,
      userId: context.userId,
      questionnaireSessionId: child.questionnaireAssessment.sessionId ?? undefined,
    }, child)
  })
  return stripScaleFinalContext(await finalizeParentAfterUnitSubmit(result))
}

export const submitQuestionnaireScaleFinalForPublic = async (
  sessionId: string,
  scaleAssessmentId: string,
  input: Omit<FinalScaleSubmitInput, 'assessmentId' | 'userId' | 'questionnaireSessionId' | 'compositeAttemptId' | 'recoveryTokenHash'>,
  resumeTokenHash: string,
) => {
  const result = await withUnitSubmitAdmission(async () => {
    const child = await questionnaireChild(scaleAssessmentId)
    if (!child || child.questionnaireAssessmentId === null || child.questionnaireAssessment?.sessionId !== sessionId) {
      throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '量表测评不属于当前会话', 403)
    }
    // PR-1: pass the already-loaded child so the impl does not re-read it.
    return submitScaleAssessmentFinalImpl({
      ...input,
      assessmentId: scaleAssessmentId,
      userId: null,
      questionnaireSessionId: sessionId,
      recoveryTokenHash: resumeTokenHash,
    }, child)
  })
  return stripScaleFinalContext(await finalizeParentAfterUnitSubmit(result))
}

export const submitCompositeScaleFinal = async (
  attemptId: string,
  itemId: string,
  input: Omit<FinalScaleSubmitInput, 'assessmentId' | 'userId' | 'compositeAttemptId' | 'questionnaireSessionId'>,
  context: { userId?: string | null; recoveryTokenHash?: string },
  responseOptions?: { receiptOnly: true },
) => withSharedControlContext(async () => {
  const child = await measureRequestPhase('final_submit_admission', () => prisma.assessment.findFirst({
    where: { compositeAttemptId: attemptId, compositeItemId: itemId },
    select: UNIFIED_SCALE_CHILD_ADMISSION_SELECT,
  }))
  if (!child) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '量表测评不存在', 404)
  if (child.compositeAttemptId !== attemptId || child.compositeItemId !== itemId) {
    throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '量表测评不属于当前单元', 403)
  }
  const builtInput = {
    ...input,
    assessmentId: child.id,
    userId: context.userId,
    compositeAttemptId: attemptId,
    recoveryTokenHash: context.recoveryTokenHash,
  }
  const result = child.runtimeGeneration === 'UNIFIED_V1'
    ? await (async () => {
      const prepared = await prepareUnifiedScaleFinalSubmission(builtInput, child)
      const write = child.status === 'COMPLETED' ? undefined : await prepareUnifiedScaleWrite(builtInput, child, prepared)
      const data = await withUnitSubmitAdmission(() => commitPreparedUnifiedScaleAssessmentFinal(
        builtInput, child, prepared, undefined, undefined, responseOptions?.receiptOnly, write,
      ))
      const shouldFinalize = Boolean(child.compositeAttemptId)
        && child.compositeAttempt?.status !== 'COMPLETED'
        && (isEducationResourceParent(child.compositeAttempt)
          || (!responseOptions?.receiptOnly && shouldReconcileTrainingParent(child.compositeAttempt)))
      return {
        ...data,
        shouldFinalize,
        finalizeAssessment: shouldFinalize ? child : null,
        committedScale: data._committedScale,
        internalContext: {
          compositeAttemptId: child.compositeAttemptId ?? null,
          attemptEpoch: child.attemptEpoch,
        },
      }
    })()
    : await withUnitSubmitAdmission(() => submitScaleAssessmentFinalImpl(builtInput, child, responseOptions?.receiptOnly))
  const finalized = await finalizeParentAfterUnitSubmit(result)
  const finalizedParentStatus = (finalized as { _finalizedParentStatus?: string })._finalizedParentStatus
  const data = stripScaleFinalContext(finalized)
  const parent = child.compositeAttempt as {
    status?: string
    assignmentRef?: string | null
    respondentType?: string | null
    asyncReportEpoch?: number | null
    trainingFeedbackSnapshotHash?: string | null
    compositeAssessment?: { productKind?: string | null; trainingFeedbackPolicyHash?: string | null } | null
  } | null | undefined
  const feedbackConfirmedNotDeferred = Boolean(
    parent
    && parent.compositeAssessment?.productKind === 'ORGANIZATION_RESOURCE'
    && parent.asyncReportEpoch === null
    && parent.trainingFeedbackSnapshotHash === null
    && parent.compositeAssessment.trainingFeedbackPolicyHash === null
    && (parent.status === 'COMPLETED' || finalizedParentStatus === 'COMPLETED'),
  )
  if (!responseOptions?.receiptOnly) {
    if (feedbackConfirmedNotDeferred && data && typeof data === 'object') {
      Object.defineProperty(data, '_preloadedRelationalFeedbackParent', {
        value: {
          assignmentRef: parent?.assignmentRef ?? null,
          respondentType: parent?.respondentType ?? null,
        },
      })
    }
    return data
  }
  const receipt = { submissionId: data.submissionId, payloadHash: data.payloadHash, replayed: Boolean(data.replayed), completed: true as const }
  if (feedbackConfirmedNotDeferred) {
    Object.defineProperty(receipt, '_receiptFeedbackConfirmedNotDeferred', { value: true })
  }
  return receipt
})

/**
 * Restart a standalone in-progress assessment without deleting its answers.
 * Embedded children are deliberately rejected here: their lifecycle belongs
 * to the enclosing Questionnaire/Composite attempt and must be restarted as
 * one unit.
 */
export const restartStandaloneScaleAssessment = async (assessmentId: string, userId: string) => {
  const created = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "assessments" WHERE "id" = ${assessmentId} FOR UPDATE
    `
    if (!locked[0]) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '量表测评记录不存在', 404)

    const current = await tx.assessment.findUnique({
      where: { id: assessmentId },
      select: {
        id: true,
        scaleId: true,
        userId: true,
        status: true,
        deliveryMode: true,
        attemptEpoch: true,
        questionnaireAssessmentId: true,
        compositeAttemptId: true,
        scale: {
          select: {
            id: true,
            code: true,
            name: true,
            instrumentVersion: true,
            instrumentClass: true,
            standardSourceKind: true,
            definition: true,
            status: true,
            visibility: true,
            libraryEntryId: true,
          },
        },
      },
    })
    if (!current) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '量表测评记录不存在', 404)
    if (current.userId !== userId) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '无权限重启此量表测评', 403)
    await assertTrainingScaleCollectionAllowed(tx,[current.scaleId])
    if (current.questionnaireAssessmentId || current.compositeAttemptId) {
      throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '嵌入式量表必须重启所属问卷或综合测评', 409)
    }
    if (current.status !== 'IN_PROGRESS') {
      throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '只有进行中的量表测评可以重启', 409)
    }

    if (current.scale.status !== 'PUBLISHED') {
      throw new InstrumentFinalSubmitError('DEFINITION_MISMATCH', '量表已不再可用于新测评', 409)
    }
    if (!(await canStartLibraryCourseScale(current.scale, userId, tx))) {
      throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '课程量表使用授权已失效', 403)
    }
    const definition = scaleDefinitionFromRecord(current.scale)
    const runtimeSnapshot = await freezeScaleRuntimeAtAttemptStart(tx as any, {
      instrumentKey: current.scale.code,
      instrumentVersion: current.scale.instrumentVersion,
      definition,
    })

    const retiredAt = new Date()
    await tx.assessment.update({
      where: { id: current.id },
      data: { status: 'ABANDONED', completedAt: retiredAt },
    })
    const next = await tx.assessment.create({
      data: {
        scaleId: current.scaleId,
        userId,
        status: 'IN_PROGRESS',
        deliveryMode: 'FINAL_ONLY',
        runtimeGeneration: 'UNIFIED_V1',
        runtimeSnapshotEncrypted: (await persistFrozenScaleRuntimeSnapshot(runtimeSnapshot, tx)),
        compiledRuntimeHash: runtimeSnapshot.compiledRuntime.compiledRuntimeHash,
        ...standaloneAdmissionPersistence({
          attemptEpoch: current.attemptEpoch + 1,
          userId,
          scale: {
            id: current.scale.id,
            code: current.scale.code,
            name: current.scale.name,
            instrumentVersion: current.scale.instrumentVersion,
          },
        }),
        attemptEpoch: current.attemptEpoch + 1,
        progress: 0,
        answers: encryptScaleAnswers([]),
      },
      include: { scale: true },
    })
    await retainFrozenScaleAssessmentImages({ assessmentId: next.id, snapshot: runtimeSnapshot, db: tx as never })
    return next
  })

  const definition = scaleDefinitionFromRecord(created.scale)
  return {
    assessment: (await loadScaleAssessmentForResponse(created)),
    scale: {
      ...scaleRunnerFromRecord(created.scale),
      id: created.scale.id,
      code: created.scale.code,
      name: created.scale.name,
      description: created.scale.description,
      instruction: created.scale.instruction,
      estimatedTime: created.scale.estimatedTime,
      definitionHash: hashScaleDefinition(definition),
    },
  }
}

export const isFinalScaleSubmitError = isInstrumentFinalSubmitError
