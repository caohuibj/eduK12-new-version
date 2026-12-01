import { advanceEmotionCheckpoint } from '../student-development/emotion/checkpoint'
import { emotionConfigSchema, emotionConfigVersion, isEmotionIdentity } from '../student-development/emotion/identity'
import { boundEmotionBank } from '../student-development/emotion/materials'
import { assertStudentDevelopmentStart } from '../student-development/support/admission.service'
import { StudentDevelopmentError } from '../student-development/plans'
import { advanceDynamicCheckpoint } from '../student-development/specialty/dynamic-checkpoint'
import { bindSchoolDynamic } from '../student-development/specialty/dynamic-school-binding'
import { assertSpecialtySlot, specialtyConfigSchema, specialtyTaskFromIdentity } from '../student-development/specialty/identity'
import { boundSpecialtyBank } from '../student-development/specialty/materials'
import { advanceScienceCheckpoint } from '../student-development/specialty/science-checkpoint'
import { advanceWorkCheckpoint } from '../student-development/specialty/work-checkpoint'
import { assertSchoolWorkProctor } from '../student-development/school-case'
import { advanceReasoningCheckpoint } from '../student-development/reasoning/checkpoint'
import { assertReasoningConfig, boundReasoningMaterials } from '../student-development/reasoning/binding'
import { reasoningConfigSchema, reasoningTaskFromIdentity } from '../student-development/reasoning/identity'
import { bindSchoolReasoningPlan } from '../student-development/reasoning/school-binding'
import { isStudentDevelopmentStepIdentity } from '../student-development/step-identity'
import { parseFrozenCognitiveAbilityBinding } from '../cognitive-ability/contract/freeze'
import { readCognitiveAbilityNativeFinalReport } from '../cognitive-ability/report/native-final'
import { matrixStepCommandSchema } from '../cognitive-ability/runtime/matrix-checkpoint'
import { advanceMatrixCheckpoint } from '../cognitive-ability/runtime/matrix-transport'
import { loadControlledMatrixMaterial, resolveControlledMatrixTask } from '../cognitive-ability/runtime/matrix-material'
import { reasoningStepCommandSchema } from '../cognitive-ability/reasoning/checkpoint'
import { advanceReasoningCheckpoint as advanceAbilityReasoningCheckpoint } from '../cognitive-ability/reasoning/transport'
import { loadControlledReasoningMaterial, resolveControlledReasoningTask } from '../cognitive-ability/reasoning/material'
import { loadControlledMemorySpeedMaterial, resolveControlledMemorySpeedTask } from '../cognitive-ability/memory-speed/native-material'
import { executeNativeMemorySpeedHttpAction } from '../cognitive-ability/memory-speed/native-http'
import { resolveEducationProductMemberScope } from '../organization/educationProductAccess'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { advanceLearningCheckpoint } from '../student-development/learning/checkpoint'
import { learningConfigSchema, learningConfigVersion, learningTaskFromIdentity } from '../student-development/learning/identity'
import { boundLearningMaterials, boundLearningPlan } from '../student-development/learning/binding'
import { LearningProtocolError } from '../student-development/learning/materials'
import type { Request, Response, Router, RequestHandler } from 'express'
import { Prisma } from '@prisma/client'
import { currentRunPopulationAuthoritySql } from '../assessment-run/currentPopulationAuthority'
import { traceAssessmentPhase, tracePrismaInteractiveTransaction, assessmentTimelineSpan, withQueryRawLabel } from '../../services/runtimeObservability'
import { withCommittedPublicTemplates } from '../assessment-runtime/public-templates'
import { z } from 'zod'
import { prisma } from '../../config/database'
import { error, instrumentError, success } from '../../utils/response'
import { isInstrumentFinalSubmitError } from '../../services/instrumentFinalSubmit'
import { isWholeSubmitAdmissionBusyError, withWholeSubmitAdmission } from '../../services/wholeSubmitAdmission'
import { decodeCompositeUnitSeeds } from '../assessment-runtime/composite-final.codec'
import {
  CompositeCheckpointError,
  deleteUnlockedCompositeCheckpoint,
  readCompositeCheckpoint,
  saveCompositeCheckpoint,
} from '../assessment-runtime/composite-checkpoint.service'
import {
  commitCompositeWholeFinal,
  prepareCompositeWholeFinal,
  validateCompositeCheckpointLockUnit,
  wholeV2SubmitSchema,
  type CommitCompositeWholeFinalInput,
} from '../assessment-runtime/composite-final.writer'
import {
  generateCompositeUnitSeeds,
  loadCompositePublicationPlan,
  projectWholeV2Template,
  type CompositePublicationPlanV1,
} from '../assessment-runtime/composite-publication-plan'
import {
  issueCompositeSlotVideoCapabilities,
  serveCompositeSlotImage,
} from '../assessment-runtime/composite-slot-media.service'
import type { AssessmentMediaCapabilityAudience } from '../assessment-media/assessment-media-capability'
import { RelationalAssessmentError } from '../assessment-relational/errors'
import { TrainingPersistenceError } from './training-persistence.policy'

const checkpointPutSchema = z.object({
  expectedRevision: z.number().int().min(0),
  attemptEpoch: z.number().int().min(1),
  drafts: z.record(z.string(), z.record(z.string(), z.unknown())),
  itemTimings: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
  lockUnit: z.object({
    slotKey: z.string().min(1).max(240),
    unit: z.discriminatedUnion('unitType', [
      z.object({
        unitType: z.literal('COGNITIVE'),
        itemId: z.string().min(1).max(240),
        randomSeed: z.string().min(1).max(240),
        trials: z.array(z.unknown()).max(20000),
        summaryMeta: z.record(z.string(), z.unknown()).optional(),
      }).strict(),
      z.object({
        unitType: z.literal('SITUATIONAL'),
        itemId: z.string().min(1).max(240),
        responses: z.record(z.string(), z.unknown()),
        researchEvents: z.array(z.unknown()).max(10000).optional(),
        totalTimeMs: z.number().finite().min(0).optional(),
      }).strict(),
    ]),
  }).strict().optional(),
}).strict()

const videoCapabilityRequestSchema = z.object({
  videoKey: z.string().min(1).max(240),
}).strict()

export interface WholeV2PersistencePolicyView {
  draftCheckpointEnabled: boolean
  draftTtlHours: number | null
  localCognitiveEnabled: boolean
  localCognitiveTtlHours: number | null
}

export interface AuthorizedWholeV2Attempt {
  attempt: CommitCompositeWholeFinalInput['attempt'] & { status?: string; respondentUserId?: string | null }
  plan: CompositePublicationPlanV1
  audience: AssessmentMediaCapabilityAudience
  educationRun?: CommitCompositeWholeFinalInput['educationRun']
  /** Server-derived from the same independently verified immutable composition origin. */
  verifiedCognitiveAbilityEntry?: 'SCHOOL' | 'TEACHER'
  participantCognitiveAbilityMetrics?: () => ReadonlyMap<string, ReadonlySet<string>>
  activeSlotKeys?: ReadonlySet<string>
  timingEnabled?: boolean
  persistencePolicy?: WholeV2PersistencePolicyView
  /** Optional frozen-policy checkpoint expiry calculator (enforces course/round cutoffs). */
  checkpointExpiresAt?: (now: Date) => Date
  verifyAuthorityInTx?: CommitCompositeWholeFinalInput['verifyAuthorityInTx']
  finalizeGovernanceInTx?: CommitCompositeWholeFinalInput['finalizeGovernanceInTx']
  buildFeedback?: CommitCompositeWholeFinalInput['buildFeedback']
}

export interface WholeV2RouteAdapter {
  schoolLearningSteps?: boolean
  cognitiveAbilityEntry?: 'SCHOOL' | 'TEACHER'
  /** Entry-specific auth middleware(s) (e.g. authenticateSchool, authenticateTeacher, etc.). */
  middleware: RequestHandler[]
  /** Optional extra middleware(s) applied specifically to POST /v2/whole/submit (e.g. submit priority). */
  submitMiddleware?: RequestHandler[]
  /** When true, submitMiddleware replaces `middleware` on POST /v2/whole/submit to avoid duplicate auth queries. */
  replaceMiddlewareOnSubmit?: boolean
  /** Optional base path prefix before `/:attemptId/...` (default `''`). */
  prefix?: string
  /** Authorize attempt ownership and resolve its frozen CompositePublicationPlanV1. */
  authorizeAttempt: (req: Request, res?: Response) => Promise<AuthorizedWholeV2Attempt>
}

function respondError(res: Response, err: unknown, fallbackMessage: string) {
  if (isWholeSubmitAdmissionBusyError(err)) {
    res.setHeader('Retry-After', String(err.retryAfterSeconds))
    return error(res, '系统交卷繁忙，请稍后重试', -1, 503)
  }
  if (err instanceof z.ZodError) {
    return error(res, err.issues[0]?.message || '请求参数格式无效', -1, 400)
  }
  if (err instanceof StudentDevelopmentError) {
    const status = err.code === 'REPORT_RESTRICTED' || err.code === 'PILOT_ONLY' ? 403 : 409
    return instrumentError(res, err.code, '当前学校方案或权限不可用。', status)
  }
  if (err instanceof StudentDevelopmentProtocolError) {
    const messages = {
      PROTOCOL_DEVIATION: '当前任务步骤或选项不可用',
      RESTART_REQUIRED: '任务中断，须锁定已完成的记录',
      MATERIAL_UNAVAILABLE: '私有试测题库不可用',
      REFERENCE_MISMATCH: '试测版本、题库或冻结配置不匹配',
    }
    return instrumentError(res, err.code, messages[err.code], 409)
  }
  if (err instanceof CompositeCheckpointError) {
    return instrumentError(res, err.code, err.message, err.statusCode)
  }
  if (isInstrumentFinalSubmitError(err)) {
    return instrumentError(res, err.code, err.message, err.statusCode)
  }
  if (err instanceof RelationalAssessmentError) {
    const status = err.code === 'RELATIONAL_ANALYSIS_ACCESS' || err.code === 'RELATIONAL_ASSIGNMENT_ACTOR' ? 403 : 409
    return instrumentError(res, err.code, err.message, status)
  }
  if (err instanceof TrainingPersistenceError) {
    return instrumentError(res, 'CHECKPOINT_POLICY_REJECTED', err.message, err.statusCode)
  }
  if (err && typeof err === 'object') {
    const known = err as { statusCode?: unknown; code?: unknown; message?: unknown }
    if (
      typeof known.statusCode === 'number'
      && known.statusCode >= 400
      && known.statusCode < 500
      && typeof known.code === 'string'
      && known.code.length > 0
    ) {
      return instrumentError(
        res,
        known.code,
        typeof known.message === 'string' && known.message ? known.message : fallbackMessage,
        known.statusCode,
      )
    }
  }
  return error(res, err instanceof Error ? err.message : fallbackMessage, -1, 500)
}

/** Zero-child-row START helper for Phase 2 single-row composite attempts.
 * Writes ONLY 1 row to composite_assessment_attempts (with publication_hash + optional unit_seeds_encrypted). */
export async function startCompositeWholeV2Attempt(
  tx: Prisma.TransactionClient,
  input: {
    id: string
    compositeAssessmentId: string
    plan: CompositePublicationPlanV1
    participantKey: string
    attemptNo: number
    userId?: string | null
    subjectUserId?: string | null
    respondentUserId?: string | null
    respondentType?: string | null
    deliveryCourseId?: string | null
    assignmentRef?: string | null
    episodeId?: string | null
    consentId?: string | null
    accessTokenId?: string | null
    recoveryTokenHash?: string | null
    anonymousCode?: string | null
    receiptOnly?: boolean
  },
): Promise<{
  attemptId: string
  attemptEpoch: number
  publicationHash: string
  slotSetHash: string
  unitSeeds: Record<string, string> | null
}> {
  const attemptEpoch = 1
  await assertStudentDevelopmentStart(tx, { plan: input.plan, episodeId: input.episodeId,
    subjectId: input.subjectUserId, entry: input.assignmentRef ? 'SCHOOL' : undefined })
  const generatedSeeds = generateCompositeUnitSeeds(input.plan, input.id, attemptEpoch)
  await tx.compositeAssessmentAttempt.create({
    data: {
      id: input.id,
      compositeAssessmentId: input.compositeAssessmentId,
      participantKey: input.participantKey,
      attemptNo: input.attemptNo,
      attemptEpoch,
      status: 'IN_PROGRESS',
      deliveryMode: 'FINAL_ONLY',
      runtimeGeneration: 'UNIFIED_V1',
      userId: input.userId ?? null,
      subjectUserId: input.subjectUserId ?? null,
      respondentUserId: input.respondentUserId ?? null,
      respondentType: input.respondentType ?? null,
      deliveryCourseId: input.deliveryCourseId ?? null,
      assignmentRef: input.assignmentRef ?? null,
      episodeId: input.episodeId ?? null,
      consentId: input.consentId ?? null,
      accessTokenId: input.accessTokenId ?? null,
      recoveryTokenHash: input.recoveryTokenHash ?? null,
      anonymousCode: input.anonymousCode ?? null,
      receiptOnly: Boolean(input.receiptOnly),
      publicationHash: input.plan.publicationHash,
      frozenActiveSlotSetHash: input.plan.slotSetHash,
      unitSeedsEncrypted: generatedSeeds?.encrypted ?? null,
    },
  })
  return {
    attemptId: input.id,
    attemptEpoch,
    publicationHash: input.plan.publicationHash,
    slotSetHash: input.plan.slotSetHash,
    unitSeeds: generatedSeeds?.seeds ?? null,
  }
}

/** Mounts the unified Phase 2 V2 whole-submit, checkpoint, and slot-media routes
 * onto any entry router (Training authenticated/public, School, Teacher). */
function controlledSlots(ctx: AuthorizedWholeV2Attempt): ReadonlySet<string> {
  return new Set(ctx.plan.slots.filter(slot => slot.unitType === 'COGNITIVE' && (slot.sessionSnapshot.cognitiveAbilityBinding
    || resolveControlledMatrixTask(slot.testType, slot.sessionSnapshot.engineVersion, slot.sessionSnapshot.scoringVersion)
    || resolveControlledReasoningTask(slot.testType, slot.sessionSnapshot.engineVersion, slot.sessionSnapshot.scoringVersion)
    || resolveControlledMemorySpeedTask(slot.testType, slot.sessionSnapshot.engineVersion, slot.sessionSnapshot.scoringVersion)
    || isStudentDevelopmentStepIdentity(slot.testType, slot.sessionSnapshot.engineVersion, slot.sessionSnapshot.scoringVersion)))
    .map(slot => slot.slotKey))
}

function projectCheckpoint(ctx: AuthorizedWholeV2Attempt, snapshot: Awaited<ReturnType<typeof readCompositeCheckpoint>>) {
  const ownedSlots = controlledSlots(ctx)
  if (!snapshot.envelope || !ownedSlots.size) return snapshot
  return { ...snapshot, envelope: {
    ...snapshot.envelope,
    drafts: Object.fromEntries(Object.entries(snapshot.envelope.drafts).filter(([key]) => !ownedSlots.has(key))),
    lockedUnits: Object.fromEntries(Object.entries(snapshot.envelope.lockedUnits).map(([key, unit]) =>
      [key, ownedSlots.has(key) && unit.unitType === 'COGNITIVE' ? { ...unit, trials: [] } : unit])),
  } }
}

const abilityCheckpointRequest = z.object({
  attemptEpoch: z.number().int().positive(),
  expectedRevision: z.number().int().nonnegative(),
  action: z.unknown(),
}).strict()

const learningStepSchema = z.object({
  attemptEpoch: z.number().int().positive(),
  expectedRevision: z.number().int().nonnegative(),
  action: z.discriminatedUnion('type', [
    z.object({ type: z.literal('start') }).strict(),
    z.object({ type: z.literal('present') }).strict(),
    z.object({ type: z.literal('commit'), command: z.record(z.string(), z.unknown()) }).strict(),
    z.object({ type: z.literal('refresh') }).strict(),
  ]),
}).strict()

export function mountCompositeWholeV2Routes(router: Router, adapter: WholeV2RouteAdapter): void {
  const base = `${adapter.prefix ?? ''}/:attemptId`
  const mw = adapter.middleware

  if (adapter.cognitiveAbilityEntry) router.post(`${base}/v2/cognitive-ability/:slotKey`, ...mw, async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store')
    try {
      const ctx = await adapter.authorizeAttempt(req, res)
      const { attemptEpoch, expectedRevision, action } = abilityCheckpointRequest.parse(req.body)
      const actorId = req.user?.userId
      const allowedSlotKeys = ctx.activeSlotKeys ?? new Set(ctx.plan.slots.map(slot => slot.slotKey))
      const slot = ctx.plan.slots.find(slot => slot.slotKey === req.params.slotKey && allowedSlotKeys.has(slot.slotKey))
      const abilityBinding = slot?.unitType === 'COGNITIVE'
        ? parseFrozenCognitiveAbilityBinding(slot.sessionSnapshot.cognitiveAbilityBinding) : null
      const verifyAuthority = ctx.verifyAuthorityInTx
      if (!actorId || ctx.audience !== 'authenticated' || !verifyAuthority || !ctx.educationRun
        || ctx.attempt.userId !== actorId || req.user?.accountDomain !== 'SCHOOL'
        || ctx.verifiedCognitiveAbilityEntry !== adapter.cognitiveAbilityEntry
        || slot?.unitType !== 'COGNITIVE' || !abilityBinding || abilityBinding.entryType !== adapter.cognitiveAbilityEntry) {
        return instrumentError(res, 'STALE_ATTEMPT', '当前分配或施测角色不可用', 404)
      }
      const identity = [slot.testType, slot.sessionSnapshot.engineVersion, slot.sessionSnapshot.scoringVersion] as const
      const matrixTask = resolveControlledMatrixTask(...identity)
      const abilityReasoningTask = resolveControlledReasoningTask(...identity)
      const memorySpeedTask = resolveControlledMemorySpeedTask(...identity)
      const self = abilityBinding.assessorMode === 'SELF' && ctx.attempt.subjectUserId === actorId
      const organizationId = ctx.attempt.organizationId
      const schoolExaminer = (abilityReasoningTask || memorySpeedTask || matrixTask) && abilityBinding.assessorMode === 'EXAMINER'
        && adapter.cognitiveAbilityEntry === 'SCHOOL' && req.user?.role === 'TEACHER'
        && organizationId && ctx.attempt.respondentUserId === actorId
        && ctx.attempt.subjectUserId && ctx.attempt.subjectUserId !== actorId
      if (!self && !schoolExaminer) {
        return instrumentError(res, 'STALE_ATTEMPT', '当前分配或施测角色不可用', 404)
      }
      if (attemptEpoch !== ctx.attempt.attemptEpoch || ctx.attempt.status !== 'IN_PROGRESS') {
        return instrumentError(res, 'STALE_ATTEMPT', '作答已结束或版本已变更', 409)
      }
      const seeds = ctx.attempt.unitSeedsEncrypted ? decodeCompositeUnitSeeds(ctx.attempt.unitSeedsEncrypted) : null
      const seed = seeds?.seeds[slot.slotKey]
      if ((!matrixTask && !abilityReasoningTask && !memorySpeedTask) || !seed || seeds?.attemptId !== ctx.attempt.id || seeds.attemptEpoch !== attemptEpoch) {
        throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
      }
      const now = new Date()
      const expiresAt = ctx.checkpointExpiresAt?.(now) ?? new Date(ctx.attempt.startedAt.getTime() + 86_400_000)
      const binding = { attemptId: ctx.attempt.id, attemptEpoch, publicationHash: ctx.plan.publicationHash,
        allowedSlotKeys, slotKey: slot.slotKey, itemId: slot.itemId, expiresAt }
      const verifyExaminer = async (tx: Prisma.TransactionClient) => {
        if (!schoolExaminer || !organizationId) return false
        const examiner = await resolveEducationProductMemberScope({
          actorUserId: actorId, organizationId, product: 'HUISCHOOL', requiredCapability: 'PSYCHOLOGY_STAFF',
        }, tx)
        if (!examiner) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
        return true
      }
      if (memorySpeedTask) {
        const material = loadControlledMemorySpeedMaterial(memorySpeedTask, slot.sessionSnapshot.config)
        const result = await prisma.$transaction(async tx => {
          await verifyAuthority(tx)
          return executeNativeMemorySpeedHttpAction(tx, {
            task: memorySpeedTask, material, frozenBinding: abilityBinding, binding, seed, action, expectedRevision, now,
            verifiedExaminer: await verifyExaminer(tx),
          })
        })
        return success(res, result)
      }
      if (matrixTask) {
        const parsedAction = matrixStepCommandSchema.parse(action)
        const material = loadControlledMatrixMaterial(matrixTask, slot.sessionSnapshot.config)
        const result = await prisma.$transaction(async tx => {
          await verifyAuthority(tx)
          await verifyExaminer(tx)
          return advanceMatrixCheckpoint(tx, {
            task: matrixTask, matrixBinding: abilityBinding, material, binding, seed, action: parsedAction, expectedRevision, now,
          })
        })
        return success(res, result)
      }
      if (!abilityReasoningTask) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
      const parsedAction = reasoningStepCommandSchema.parse(action)
      const material = loadControlledReasoningMaterial(abilityReasoningTask, slot.sessionSnapshot.config)
      const result = await prisma.$transaction(async tx => {
        await verifyAuthority(tx)
        const verifiedExaminer = await verifyExaminer(tx)
        return advanceAbilityReasoningCheckpoint(tx, {
          task: abilityReasoningTask, reasoningBinding: abilityBinding, material, binding, seed, action: parsedAction,
          expectedRevision, now, verifiedExaminer,
        })
      })
      return success(res, result)
    } catch (cause) {
      return respondError(res, cause, '当前认知测评步骤暂不可用')
    }
  })

  if (adapter.schoolLearningSteps) router.post(`${base}/v2/learning/:slotKey`, ...mw, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'private, no-store')
    try {
      const ctx = await adapter.authorizeAttempt(req, res)
      if (req.user?.accountDomain !== 'SCHOOL'
        || ctx.attempt.userId !== req.user.userId || !ctx.verifyAuthorityInTx || !ctx.educationRun) {
        return instrumentError(res, 'STALE_ATTEMPT', '此试测仅适用于本人的学校任务分配', 403)
      }
      const { attemptEpoch, expectedRevision, action } = learningStepSchema.parse(req.body)
      if (attemptEpoch !== ctx.attempt.attemptEpoch || ctx.attempt.status !== 'IN_PROGRESS') {
        return instrumentError(res, 'STALE_ATTEMPT', '作答已结束或版本已变更', 409)
      }
      const allowedSlotKeys = ctx.activeSlotKeys ?? new Set(ctx.plan.slots.map(slot => slot.slotKey))
      const slot = ctx.plan.slots.find(slot => slot.slotKey === req.params.slotKey && allowedSlotKeys.has(slot.slotKey))
      if (slot?.unitType !== 'COGNITIVE') throw new LearningProtocolError('REFERENCE_MISMATCH')
      const { engineVersion, scoringVersion, configVersion } = slot.sessionSnapshot
      const learningTask = learningTaskFromIdentity(slot.testType, engineVersion, scoringVersion)
      const reasoningTask = reasoningTaskFromIdentity(slot.testType, engineVersion, scoringVersion)
      const specialtyTask = specialtyTaskFromIdentity(slot.testType, engineVersion, scoringVersion)
      const emotionTask = isEmotionIdentity(slot.testType, engineVersion, scoringVersion)
      const proctorWork = specialtyTask === 'G05' || specialtyTask === 'G07'
      if (req.user.role !== (proctorWork ? 'TEACHER' : 'STUDENT')) {
        return instrumentError(res, 'STALE_ATTEMPT', '当前账号不是此环节的指定作答角色', 403)
      }
      const seeds = ctx.attempt.unitSeedsEncrypted ? decodeCompositeUnitSeeds(ctx.attempt.unitSeedsEncrypted) : null
      const seed = seeds?.seeds[slot.slotKey]
      if ((!learningTask && !reasoningTask && !specialtyTask && !emotionTask) || !seed || seeds?.attemptId !== ctx.attempt.id || seeds.attemptEpoch !== attemptEpoch
        || (slot.profile !== 'standard' && slot.profile !== 'research')) throw new LearningProtocolError('REFERENCE_MISMATCH')
      const now = new Date()
      const expiresAt = ctx.checkpointExpiresAt?.(now) ?? new Date(ctx.attempt.startedAt.getTime() + 86_400_000)
      const binding = { attemptId: ctx.attempt.id, attemptEpoch, publicationHash: ctx.plan.publicationHash,
        allowedSlotKeys, slotKey: slot.slotKey, itemId: slot.itemId, expiresAt }
      const result = await prisma.$transaction(async tx => {
        await ctx.verifyAuthorityInTx!(tx)
        if (learningTask) {
          const config = learningConfigSchema.parse(slot.sessionSnapshot.config)
          if (configVersion !== learningConfigVersion(config.band, config.form)) throw new LearningProtocolError('REFERENCE_MISMATCH')
          const materials = boundLearningMaterials()
          const plan = boundLearningPlan(learningTask, config, seed, materials)
          return advanceLearningCheckpoint(tx, { binding, plan, materials, action, expectedRevision, now })
        }
        if (emotionTask) {
          const config = emotionConfigSchema.parse(slot.sessionSnapshot.config)
          if (emotionConfigVersion(config) !== configVersion || ctx.attempt.userId !== ctx.attempt.subjectUserId
            || (ctx.plan.studentDevelopment && ctx.plan.studentDevelopment.planKey !== 'H_E'))
            throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
          const bank = boundEmotionBank()
          return advanceEmotionCheckpoint(tx, { binding, config, seed, bank, action, expectedRevision, now })
        }
        if (specialtyTask) {
          const config = specialtyConfigSchema.parse(slot.sessionSnapshot.config)
          assertSpecialtySlot(config, { task: specialtyTask, configVersion, profile: slot.profile })
          const { organizationId, userId, subjectUserId } = ctx.attempt
          if (!organizationId || !userId || !subjectUserId) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
          const schoolCase = { attemptId: ctx.attempt.id, ...ctx.educationRun!, actorId: userId, organizationId }
          const bank = boundSpecialtyBank()
          const common = { binding, seed, bank, action, expectedRevision, now }
          if (config.task === 'G04') {
            const linked = await bindSchoolDynamic(tx, schoolCase, config, bank)
            return advanceDynamicCheckpoint(tx, { ...common, ...linked, config })
          }
          if (config.task === 'G06') {
            if (userId !== subjectUserId) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
            return advanceScienceCheckpoint(tx, { ...common, config })
          }
          await assertSchoolWorkProctor(tx, schoolCase, subjectUserId)
          return advanceWorkCheckpoint(tx, { ...common, config, confirmedSchoolProctor: true })
        }
        const { organizationId, userId } = ctx.attempt
        if (!reasoningTask || !organizationId || !userId || userId !== ctx.attempt.subjectUserId)
          throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
        const config = reasoningConfigSchema.parse(slot.sessionSnapshot.config)
        assertReasoningConfig(config, configVersion)
        const materials = boundReasoningMaterials()
        const { plan, prior } = await bindSchoolReasoningPlan(tx, { attemptId: ctx.attempt.id, ...ctx.educationRun!,
          actorId: userId, organizationId, task: reasoningTask, config, seed, materials })
        return advanceReasoningCheckpoint(tx, { binding, plan, prior, materials, action, expectedRevision, now })
      })
      return success(res, result)
    } catch (err) {
      return respondError(res, err, '学校试测步骤暂不可用')
    }
  })

  if (adapter.cognitiveAbilityEntry) router.get(`${base}/v2/cognitive-ability/report`, ...mw, async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store')
    try {
      const ctx = await adapter.authorizeAttempt(req, res)
      const actorId = req.user?.userId
      if (!actorId || ctx.audience !== 'authenticated' || ctx.attempt.status !== 'COMPLETED' || ctx.attempt.receiptOnly
        || req.user?.accountDomain !== 'SCHOOL' || ctx.verifiedCognitiveAbilityEntry !== adapter.cognitiveAbilityEntry
        || ctx.attempt.userId !== actorId || ctx.attempt.subjectUserId !== actorId) {
        return instrumentError(res, 'REPORT_NOT_FOUND', '当前报告不可用', 404)
      }
      const { educationRun, verifyAuthorityInTx, participantCognitiveAbilityMetrics } = ctx
      if (!educationRun || !verifyAuthorityInTx || !participantCognitiveAbilityMetrics)
        return instrumentError(res, 'REPORT_NOT_FOUND', '当前报告不可用', 404)
      const productScope = adapter.cognitiveAbilityEntry === 'TEACHER' ? 'HUITEACHER_ONLY' : 'CAMPUS_ONLY'
      const report = await prisma.$transaction(async tx => {
        await verifyAuthorityInTx(tx)
        const [current] = await tx.$queryRaw<{ id: string }[]>`
          SELECT e.id FROM assessment_run_executions e
          WHERE e.id = ${educationRun.executionId} AND e.runtime_binding_kind = 'COMPOSITE'
            AND e.runtime_binding_ref = ${ctx.attempt.id} AND e.status = 'COMPLETED'
            AND ${currentRunPopulationAuthoritySql(Prisma.sql`e.id`, 'REPORT_READ', productScope)}
        `
        if (!current) throw new Error('REPORT_NOT_FOUND')
        const permittedMetricsBySlot = new Map([...participantCognitiveAbilityMetrics()]
          .filter(([slotKey]) => !ctx.activeSlotKeys || ctx.activeSlotKeys.has(slotKey)))
        if (!permittedMetricsBySlot.size) throw new Error('REPORT_NOT_FOUND')
        return readCognitiveAbilityNativeFinalReport(tx, {
          plan: ctx.plan,
          authorization: {
            attemptId: ctx.attempt.id,
            attemptEpoch: ctx.attempt.attemptEpoch,
            organizationId: ctx.attempt.organizationId ?? null,
            audience: 'participant',
            permittedSlotKeys: new Set(permittedMetricsBySlot.keys()),
            permittedMetricsBySlot,
          },
        })
      })
      return success(res, report)
    } catch (cause) {
      if (cause instanceof Error && cause.message === 'REPORT_NOT_FOUND') {
        return instrumentError(res, 'REPORT_NOT_FOUND', '当前报告不可用', 404)
      }
      return respondError(res, cause, '读取认知任务报告失败')
    }
  })

  router.get(`${base}/v2/whole`, ...mw, async (req: Request, res: Response) => {
    try {
      const ctx = await adapter.authorizeAttempt(req, res)
      const unitSeeds = ctx.attempt.unitSeedsEncrypted
        ? decodeCompositeUnitSeeds(ctx.attempt.unitSeedsEncrypted).seeds
        : null
      const checkpoint = await readCompositeCheckpoint(prisma, {
        attemptId: ctx.attempt.id,
        attemptEpoch: ctx.attempt.attemptEpoch,
        publicationHash: ctx.plan.publicationHash,
      })
      let existingReceipt: {
        status: 'COMPLETED'
        attemptId: string
        attemptEpoch: number
        submissionId: string
        payloadHash: string
        aggregateHash: string
        factsHash: string
        rawHash: string
        completedAt: string
        replayed: true
        receiptOnly: boolean
        feedbackAvailable: boolean
      } | null = null
      if (ctx.attempt.status === 'COMPLETED') {
        const finalRows = await prisma.$queryRaw<Array<{
          attemptId: string
          attemptEpoch: number
          submissionId: string
          payloadHash: string
          aggregateHash: string
          factsHash: string
          rawHash: string
          completedAt: Date
        }>>(Prisma.sql`
          SELECT attempt_id AS "attemptId",
            attempt_epoch AS "attemptEpoch",
            submission_id AS "submissionId",
            payload_hash AS "payloadHash",
            aggregate_hash AS "aggregateHash",
            facts_hash AS "factsHash",
            raw_hash AS "rawHash",
            completed_at AS "completedAt"
          FROM composite_attempt_finals
          WHERE attempt_id = ${ctx.attempt.id} AND attempt_epoch = ${ctx.attempt.attemptEpoch}
          LIMIT 1
        `)
        const row = finalRows[0]
        if (row) {
          existingReceipt = {
            status: 'COMPLETED',
            attemptId: row.attemptId,
            attemptEpoch: row.attemptEpoch,
            submissionId: row.submissionId,
            payloadHash: row.payloadHash,
            aggregateHash: row.aggregateHash,
            factsHash: row.factsHash,
            rawHash: row.rawHash,
            completedAt: row.completedAt.toISOString(),
            replayed: true,
            receiptOnly: ctx.attempt.receiptOnly,
            feedbackAvailable: !ctx.attempt.receiptOnly,
          }
        }
      }
      return success(res, {
        executionMode: 'WHOLE_V2',
        attemptId: ctx.attempt.id,
        attemptEpoch: ctx.attempt.attemptEpoch,
        status: ctx.attempt.status ?? 'IN_PROGRESS',
        publicationHash: ctx.plan.publicationHash,
        slotSetHash: ctx.plan.slotSetHash,
        templateHash: ctx.plan.publicationHash,
        activeSlotKeys: ctx.activeSlotKeys ? [...ctx.activeSlotKeys] : null,
        receiptOnly: ctx.attempt.receiptOnly,
        timingEnabled: ctx.timingEnabled === true,
        ...(ctx.persistencePolicy ? { persistencePolicy: ctx.persistencePolicy } : {}),
        unitSeeds,
        checkpoint: projectCheckpoint(ctx, checkpoint),
        ...(existingReceipt ? { existingReceipt } : {}),
      })
    } catch (err) {
      return respondError(res, err, '获取整卷定义失败')
    }
  })

  router.get(`${base}/v2/whole/template/:templateHash`, ...mw, async (req: Request, res: Response) => {
    try {
      const ctx = await adapter.authorizeAttempt(req, res)
      const plan = req.params.templateHash === ctx.plan.publicationHash
        ? ctx.plan
        : await loadCompositePublicationPlan(req.params.templateHash)
      if (plan.publicationHash !== ctx.plan.publicationHash) {
        return error(res, '模板摘要与当前作答冻结版本不一致', -1, 409)
      }
      res.setHeader('Cache-Control', 'private, max-age=3600, immutable')
      return success(res, projectWholeV2Template(plan))
    } catch (err) {
      return respondError(res, err, '获取整卷模板失败')
    }
  })

  router.get(`${base}/v2/checkpoint`, ...mw, async (req: Request, res: Response) => {
    try {
      const ctx = await adapter.authorizeAttempt(req, res)
      const snapshot = await readCompositeCheckpoint(prisma, {
        attemptId: ctx.attempt.id,
        attemptEpoch: ctx.attempt.attemptEpoch,
        publicationHash: ctx.plan.publicationHash,
      })
      return success(res, projectCheckpoint(ctx, snapshot))
    } catch (err) {
      return respondError(res, err, '读取草稿失败')
    }
  })

  router.put(`${base}/v2/checkpoint`, ...mw, async (req: Request, res: Response) => {
    try {
      const ctx = await adapter.authorizeAttempt(req, res)
      const parsed = checkpointPutSchema.parse(req.body)
      if (parsed.attemptEpoch !== ctx.attempt.attemptEpoch) {
        return instrumentError(res, 'STALE_ATTEMPT', '作答版本已变更', 409)
      }
      const allowedSlotKeys = ctx.activeSlotKeys ?? new Set(ctx.plan.slots.map(s => s.slotKey))
      const serverOwnedSlots = controlledSlots(ctx)
      if (Object.keys(parsed.drafts).some(key => serverOwnedSlots.has(key))
        || (parsed.lockUnit && serverOwnedSlots.has(parsed.lockUnit.slotKey))) {
        return instrumentError(res, 'DEFINITION_MISMATCH', '学校试测仅接受服务端步骤记录', 409)
      }
      // Cognitive/SJT monotonic lockUnit is mandatory anti-tamper measurement evidence
      // and is always permitted; optional plain draft autosaves obey persistencePolicy.
      if (!parsed.lockUnit && ctx.persistencePolicy && !ctx.persistencePolicy.draftCheckpointEnabled) {
        return instrumentError(res, 'CHECKPOINT_NOT_ENABLED', '此作答未启用云端草稿保存策略', 403)
      }
      if (parsed.lockUnit) {
        if (!allowedSlotKeys.has(parsed.lockUnit.slotKey)) {
          return instrumentError(res, 'DEFINITION_MISMATCH', `锁定槽位不在本次作答范围：${parsed.lockUnit.slotKey}`, 409)
        }
        validateCompositeCheckpointLockUnit({
          plan: ctx.plan,
          unitSeedsEncrypted: ctx.attempt.unitSeedsEncrypted,
          slotKey: parsed.lockUnit.slotKey,
          unit: parsed.lockUnit.unit,
        })
      }
      const now = new Date()
      const ttlHours = ctx.persistencePolicy?.draftTtlHours ?? 24
      // Enforce frozen Training course/round cutoffs via trainingCheckpointExpiry when present (P1-02);
      // mandatory Cognitive/SJT lockUnit saves without draft policy retain a 24h lock horizon.
      const expiresAt = ctx.checkpointExpiresAt && !parsed.lockUnit
        ? ctx.checkpointExpiresAt(now)
        : ctx.checkpointExpiresAt && ctx.persistencePolicy?.draftCheckpointEnabled
          ? ctx.checkpointExpiresAt(now)
          : new Date(now.getTime() + ttlHours * 3_600_000)
      const snapshot = await prisma.$transaction(tx => saveCompositeCheckpoint(tx, {
        attemptId: ctx.attempt.id,
        attemptEpoch: ctx.attempt.attemptEpoch,
        publicationHash: ctx.plan.publicationHash,
        expectedRevision: parsed.expectedRevision,
        drafts: ctx.persistencePolicy && !ctx.persistencePolicy.draftCheckpointEnabled ? {} : parsed.drafts,
        itemTimings: ctx.timingEnabled === true ? parsed.itemTimings : undefined,
        lockUnit: parsed.lockUnit,
        serverOwnedDraftSlots: serverOwnedSlots,
        allowedSlotKeys,
        expiresAt,
        verifyAttemptActive: true,
      }))
      return success(res, projectCheckpoint(ctx, snapshot))
    } catch (err) {
      return respondError(res, err, '保存草稿失败')
    }
  })

  router.delete(`${base}/v2/checkpoint`, ...mw, async (req: Request, res: Response) => {
    try {
      const ctx = await adapter.authorizeAttempt(req, res)
      if (controlledSlots(ctx).size) {
        return instrumentError(res, 'CHECKPOINT_LOCKED_UNIT_IMMUTABLE', '学校试测记录由服务端锁定保存', 409)
      }
      const rawRev = req.query.expectedRevision
      const expectedRevision = typeof rawRev === 'string' && /^\d+$/.test(rawRev) ? Number(rawRev) : undefined
      const result = await prisma.$transaction(tx => deleteUnlockedCompositeCheckpoint(tx, {
        attemptId: ctx.attempt.id,
        attemptEpoch: ctx.attempt.attemptEpoch,
        publicationHash: ctx.plan.publicationHash,
        ...(expectedRevision !== undefined ? { expectedRevision } : {}),
        verifyAttemptActive: true,
      }))
      return success(res, result)
    } catch (err) {
      return respondError(res, err, '清空草稿失败')
    }
  })

  const submitMw = adapter.replaceMiddlewareOnSubmit && adapter.submitMiddleware
    ? adapter.submitMiddleware
    : [...mw, ...(adapter.submitMiddleware ?? [])]
  router.post(`${base}/v2/whole/submit`, ...submitMw, async (req: Request, res: Response) => {
    try {
      const ctx = await adapter.authorizeAttempt(req, res)
      const parsedSubmit = wholeV2SubmitSchema.parse(req.body)
      // Enforce frozen timing governance at the server submit boundary (P1-03):
      // when optional Scale timing is not explicitly enabled on this attempt,
      // strip client-supplied per-item timing fields before scoring & FINAL persistence.
      const submit = ctx.timingEnabled === true
        ? parsedSubmit
        : {
            ...parsedSubmit,
            units: Object.fromEntries(
              Object.entries(parsedSubmit.units).map(([slotKey, unit]) => {
                if (unit.unitType !== 'SCALE') return [slotKey, unit]
                const { timings: _droppedTimings, ...rest } = unit
                return [
                  slotKey,
                  {
                    ...rest,
                    answers: unit.answers.map(({ itemCode, responseValue }) => ({
                      itemCode,
                      responseValue,
                    })),
                  },
                ]
              }),
            ),
          }
      const admissionQueuedAt = process.hrtime.bigint()
      const receipt = await withWholeSubmitAdmission(
        async () => {
          assessmentTimelineSpan('whole.v2.admission_wait', admissionQueuedAt)
          const input: CommitCompositeWholeFinalInput = {
            attempt: ctx.attempt,
            plan: ctx.plan,
            submit,
            educationRun: ctx.educationRun,
            activeSlotKeys: ctx.activeSlotKeys,
            verifyAuthorityInTx: ctx.verifyAuthorityInTx,
            finalizeGovernanceInTx: ctx.finalizeGovernanceInTx,
            buildFeedback: ctx.buildFeedback,
            draftCheckpointEnabled: ctx.persistencePolicy?.draftCheckpointEnabled,
          }
          const prepared = await traceAssessmentPhase('whole.v2.prepare', () => prepareCompositeWholeFinal(input))
          return withCommittedPublicTemplates(
            work => tracePrismaInteractiveTransaction('whole', prisma, work),
            tx => withQueryRawLabel('whole.v2.sql', () => commitCompositeWholeFinal(tx, input, prepared)),
          )
        },
        ctx.audience === 'public',
      )
      return success(res, receipt)
    } catch (err) {
      return respondError(res, err, '提交整卷失败')
    }
  })

  router.get(`${base}/slots/:slotKey/assets/:assetId/content`, ...mw, async (req: Request, res: Response) => {
    try {
      const ctx = await adapter.authorizeAttempt(req, res)
      if (ctx.activeSlotKeys && !ctx.activeSlotKeys.has(req.params.slotKey)) {
        return error(res, '无权访问未激活槽位的媒体资源', -1, 403)
      }
      return await serveCompositeSlotImage({
        plan: ctx.plan,
        slotKey: req.params.slotKey,
        assetId: req.params.assetId,
        res,
      })
    } catch (err) {
      return respondError(res, err, '加载测评图片失败')
    }
  })

  router.post(`${base}/slots/:slotKey/video-capabilities`, ...mw, async (req: Request, res: Response) => {
    try {
      const ctx = await adapter.authorizeAttempt(req, res)
      if (ctx.activeSlotKeys && !ctx.activeSlotKeys.has(req.params.slotKey)) {
        return error(res, '无权访问未激活槽位的视频资源', -1, 403)
      }
      const body = videoCapabilityRequestSchema.parse(req.body)
      const sources = await issueCompositeSlotVideoCapabilities({
        plan: ctx.plan,
        attemptId: ctx.attempt.id,
        slotKey: req.params.slotKey,
        videoKey: body.videoKey,
        audience: ctx.audience,
      })
      return success(res, sources)
    } catch (err) {
      return respondError(res, err, '签发测评视频能力失败')
    }
  })
}
