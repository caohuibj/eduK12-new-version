import {readVerifiedEducationAttempt,type VerifiedEducationAttempt} from '../assessment-run/education-start-context'
import { trainingPersistenceMetadata } from '../composite/training-persistence.policy'
import { assertTrainingChildSelected, TRAINING_VARIANT_PARENT_MARKER_SELECT } from '../composite/training-variant-child-scope'
import { onlineSituationalCanonicalTaskSatisfaction } from './situational-task-satisfaction'
import { publicSjtOnlineMetadata } from './authoring/online'
import { resolveSituationalRelease, type ResolvedSituationalRelease } from './situational-release.service'
import { deriveSituationalAssignment, assignedSituationalRunnerDefinition } from './situation-assignment'
import { frozenSituationalScientificProjection } from './onboarding/scientific-schema'
import { Prisma } from '@prisma/client'
import { prisma } from '../../config/database'
import { measureRequestPhaseSync } from '../../services/runtimeObservability'
import {
  compileSituationRuntime,
} from '../assessment-runtime/compiler'
import {
  decryptFrozenSituationalRuntimeSnapshot,
  encryptFrozenSituationalRuntimeSnapshot,
  freezeSituationalRuntimeAtAttemptStart,
  type FrozenSituationalRuntimeSnapshotV1,
} from '../assessment-runtime/situational-runtime-snapshot'
import { getParticipantKey } from '../assessment-runtime/participant-key'
import {
  InstrumentFinalSubmitError,
} from '../../services/instrumentFinalSubmit'
import {
  listSituationPackages,
  getSituationPackage,
  selectPublishedSituationPackage,
  validateSituationPackage,
  type SituationPackage,
} from './situation-package.registry'
import { resolveSituationalScientificMaturity, resolveSituationalScientificContext, currentSituationalScientificProjection } from './scientific-maturity'
import { situationalAssetReferences } from './situation-definition'
import { runnerSituationRuntimeDefinition } from './situation-runtime-definition'
import type { SituationalResultV1 } from './situation-scoring'
import {
  decryptUnifiedRuntimePayload,
} from '../assessment-runtime/security'
import {
  parseCanonicalUnitResultEnvelope,
  type CanonicalUnitResultEnvelopeV1,
} from '../assessment-runtime/unit-result'
import {
  ASSESSMENT_FROZEN_RUNTIME_MEDIA_FIELD,
  ASSESSMENT_FROZEN_RUNTIME_REFERENCE_TYPE,
  AssessmentAssetValidationError,
  retainAssessmentAssetReferences,
} from '../assessment-media/assessment-asset'
import { assertSituationalAssetReferencesReady } from './situational-asset.service'
import { isRelationalCohortOnlyCompositeAttempt } from '../assessment-relational/result-authority'
import { isLoadedCompositeParticipantFeedbackDeferred } from '../assessment-policy/participant-feedback'
import { trainingFeedbackAttemptSelect, trainingFeedbackParentSelect } from '../composite/training-feedback-binding'

export const SITUATIONAL_ATTEMPT_SELECT = {
  id: true,
  teacherAttemptId: true,
  teacherModuleId: true,
  surveyAttemptId: true,
  surveyPublicationId: true,
  surveySlotKey: true,
  userId: true,
  compositeAttemptId: true,
  compositeItemId: true,
  compositeSlotKey: true,
  participantKey: true,
  instrumentKey: true,
  instrumentVersion: true,
  attemptNo: true,
  status: true,
  deliveryMode: true,
  runtimeGeneration: true,
  attemptEpoch: true,
  definitionHash: true,
  compiledRuntimeHash: true,
  scorerKey: true,
  scoringVersion: true,
  frozenAt: true,
  runtimeSnapshotEncrypted: true,
  submissionId: true,
  submissionPayloadHash: true,
  submittedAt: true,
  progress: true,
  startedAt: true,
  completedAt: true,
  totalTime: true,
  resultEncrypted: true,
  canonicalResultEncrypted: true,
  createdAt: true,
  updatedAt: true,
  compositeAttempt: {
    select: {
      ...TRAINING_VARIANT_PARENT_MARKER_SELECT,
      id: true,
      userId: true,
      recoveryTokenHash: true,
      participantKey: true,
      status: true,
      attemptEpoch: true,
      contextSnapshotHash: true,
    },
  },
  compositeItem: {
    select: {
      id: true,
      type: true,
      situationalInstrumentKey: true,
      situationalInstrumentVersion: true,
    },
  },
} as const

// Participant runtime reads carry release identity on their existing parent
// relation. Do not widen the commit/write projection or re-read the parent.
const SITUATIONAL_FEEDBACK_READ_SELECT = {
  ...SITUATIONAL_ATTEMPT_SELECT,
  compositeAttempt: { select: {
    ...SITUATIONAL_ATTEMPT_SELECT.compositeAttempt.select, ...trainingFeedbackAttemptSelect,
    compositeAssessment: { select: {
      ...TRAINING_VARIANT_PARENT_MARKER_SELECT.compositeAssessment.select, ...trainingFeedbackParentSelect,
    } },
  } },
} as const

export type SituationalAttemptRow = Prisma.SituationalAttemptGetPayload<{
  select: typeof SITUATIONAL_ATTEMPT_SELECT
}>

/**
 * Transaction rereads need authoritative identity/replay/result fields, but do
 * not need to retransmit the already verified frozen runtime blob or the
 * composite item relation. Keep compositeAttempt because embedded authorization
 * is intentionally rechecked inside the transaction.
 */
export const SITUATIONAL_ATTEMPT_COMMIT_SELECT = {
  ...SITUATIONAL_ATTEMPT_SELECT,
  runtimeSnapshotEncrypted: false,
  compositeItem: false,
} as const

export type SituationalAttemptCommitRow = Prisma.SituationalAttemptGetPayload<{
  select: typeof SITUATIONAL_ATTEMPT_COMMIT_SELECT
}>

export type SituationalAttemptResponseRow = Omit<
  SituationalAttemptRow,
  'runtimeSnapshotEncrypted' | 'compositeAttempt' | 'compositeItem'
>

export type SituationalAttemptRuntime = {
  trainingPersistence?: ReturnType<typeof trainingPersistenceMetadata>
  checkpointDefinitionHash?: string
  row: SituationalAttemptRow
  snapshot: FrozenSituationalRuntimeSnapshotV1
}

/**
 * Runtime identity comes exclusively from the frozen snapshot. Product release
 * state and scientific maturity are governance projections for the same exact
 * instrument identity; changing either does not alter the frozen runner/scorer.
 */
const participantReport = (report: SituationPackage['definition']['report']) => {
  const { narrative: _serverOnly, ...visible } = report
  return visible
}

const instrumentResponse = (snapshot: FrozenSituationalRuntimeSnapshotV1) => {
  const governance = getSituationPackage(snapshot.instrumentKey, snapshot.instrumentVersion)
  return {
    title: snapshot.definition.source.title,
    key: snapshot.instrumentKey,
    version: snapshot.instrumentVersion,
    definitionHash: snapshot.definitionHash,
    compiledRuntimeHash: snapshot.compiledRuntimeHash,
    scorerKey: snapshot.scorerKey,
    scoringVersion: snapshot.scoringVersion,
    frozenAt: snapshot.frozenAt,
    ...(snapshot.online ? { online: publicSjtOnlineMetadata(snapshot.online) } : {}),
    releaseStatus: governance?.releaseStatus ?? 'RETIRED' as const,
    sampling: snapshot.runnerDefinition.sampling,
    definition: snapshot.runnerDefinition,
    report: participantReport(snapshot.definition.report),
    referencePolicy: snapshot.definition.referencePolicy,
    scienceMaturity: frozenSituationalScientificProjection(snapshot.scientificContext).scientificMaturity,
    scientificContext: frozenSituationalScientificProjection(snapshot.scientificContext),
    runtimeCapabilities: snapshot.compiledRuntime.runtimeCapabilities,
  }
}

export const assertRowMatchesSnapshot = (
  row: Pick<SituationalAttemptRow, 'instrumentKey' | 'instrumentVersion' | 'definitionHash' | 'compiledRuntimeHash' | 'scorerKey' | 'scoringVersion' | 'runtimeGeneration' | 'deliveryMode' | 'frozenAt'>,
  snapshot: FrozenSituationalRuntimeSnapshotV1,
): void => {
  if (
    row.runtimeGeneration !== 'UNIFIED_V1'
    || row.deliveryMode !== 'FINAL_ONLY'
    || row.instrumentKey !== snapshot.instrumentKey
    || row.instrumentVersion !== snapshot.instrumentVersion
    || row.definitionHash !== snapshot.definitionHash
    || row.compiledRuntimeHash !== snapshot.compiledRuntimeHash
    || row.scorerKey !== snapshot.scorerKey
    || row.scoringVersion !== snapshot.scoringVersion
    || row.frozenAt.toISOString() !== snapshot.frozenAt
  ) {
    throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '测评运行时快照与尝试记录不一致', 500)
  }
}

export const assertSituationalAttemptOwner = (row: Pick<SituationalAttemptRow, 'userId' | 'participantKey' | 'surveyAttemptId'> & {teacherAttemptId?:string|null}, userId: string): void => {
  if (row.teacherAttemptId != null || row.surveyAttemptId != null || !row.userId || row.userId !== userId || row.participantKey !== getParticipantKey(userId)) {
    throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '无权限操作此情境化测评', 403)
  }
}

export type SituationalEmbeddedAccess = {
  parent?: any
  compositeAttemptId: string
  compositeItemId: string
  compositeSlotKey: string
  userId?: string
  recoveryTokenHash?: string
}

export const assertEmbeddedSituationalAttemptBinding = (
  row: Pick<SituationalAttemptRow, 'userId' | 'participantKey' | 'compositeAttemptId' | 'compositeItemId' | 'compositeSlotKey' | 'compositeAttempt' | 'surveyAttemptId'> & {teacherAttemptId?:string|null},
  input: SituationalEmbeddedAccess,
): void => {
  if (
    row.teacherAttemptId != null || row.surveyAttemptId != null
    || row.compositeAttemptId !== input.compositeAttemptId
    || row.compositeItemId !== input.compositeItemId
    || row.compositeSlotKey !== input.compositeSlotKey
    || !row.compositeAttempt
    || row.compositeAttempt.id !== input.compositeAttemptId
  ) {
    throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '情境化测评与综合测评槽位绑定不一致', 409)
  }
  const authorized = input.userId
    ? row.compositeAttempt.userId === input.userId && row.userId === input.userId && row.participantKey === getParticipantKey(input.userId)
    : Boolean(
        input.recoveryTokenHash
        && row.compositeAttempt.userId === null
        && row.userId === null
        && row.compositeAttempt.recoveryTokenHash === input.recoveryTokenHash,
      )
  if (!authorized) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '无权限操作此综合测评情境化模块', 403)
  if (row.compositeAttempt.status !== 'IN_PROGRESS' && row.compositeAttempt.status !== 'COMPLETED') {
    throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '综合测评尝试状态不可用', 409)
  }
}

export const loadSituationalAttemptRuntime = async (
  attemptId: string,
  userId: string,
): Promise<SituationalAttemptRuntime> => {
  const row = await prisma.situationalAttempt.findUnique({
    where: { id: attemptId },
    select: SITUATIONAL_FEEDBACK_READ_SELECT,
  })
  if (!row) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '情境化测评记录不存在', 404)
  assertSituationalAttemptOwner(row, userId)
  await assertTrainingChildSelected(row)
  let snapshot: FrozenSituationalRuntimeSnapshotV1
  try {
    snapshot = decryptFrozenSituationalRuntimeSnapshot(row.runtimeSnapshotEncrypted)
  } catch {
    throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '情境化测评运行时快照无法读取', 500)
  }
  assertRowMatchesSnapshot(row, snapshot)
  return { row, snapshot }
}

export const loadEmbeddedSituationalAttemptRuntime = async (
  attemptId: string,
  input: SituationalEmbeddedAccess,
): Promise<SituationalAttemptRuntime> => {
  const row = await prisma.situationalAttempt.findUnique({
    where: { id: attemptId },
    select: {
      ...SITUATIONAL_FEEDBACK_READ_SELECT,
      compositeAttempt: { select: {
        ...SITUATIONAL_FEEDBACK_READ_SELECT.compositeAttempt.select,
        compositeAssessmentId: true, deliveryCourseId: true,
        trainingPersistenceSnapshot: true, trainingPersistenceSnapshotHash: true,
        frozenActiveSlotSetHash: true,
      } },
    },
  })
  if (!row) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '情境化测评记录不存在', 404)
  assertEmbeddedSituationalAttemptBinding(row, input)
  await assertTrainingChildSelected(row, { parent: input.parent })
  let snapshot: FrozenSituationalRuntimeSnapshotV1
  try {
    snapshot = decryptFrozenSituationalRuntimeSnapshot(row.runtimeSnapshotEncrypted)
  } catch {
    throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '情境化测评运行时快照无法读取', 500)
  }
  assertRowMatchesSnapshot(row, snapshot)
  const trainingPersistence = row.compositeAttempt ? trainingPersistenceMetadata(row.compositeAttempt) : undefined
  return { row, snapshot, ...(trainingPersistence ? {
    trainingPersistence, checkpointDefinitionHash: row.compositeAttempt!.frozenActiveSlotSetHash ?? undefined,
  } : {}) }
}

const decodeStoredResult = (row: Pick<SituationalAttemptRow, 'resultEncrypted' | 'canonicalResultEncrypted'>): {
  result: SituationalResultV1
  canonicalResult: CanonicalUnitResultEnvelopeV1
} | null => {
  if (!row.resultEncrypted || !row.canonicalResultEncrypted) return null
  try {
    const result = decryptUnifiedRuntimePayload<SituationalResultV1>(row.resultEncrypted)
    const canonicalResult = parseCanonicalUnitResultEnvelope(
      decryptUnifiedRuntimePayload<unknown>(row.canonicalResultEncrypted),
    )
    if (canonicalResult.core.unitType !== 'SITUATIONAL') throw new Error('wrong canonical unit type')
    if (!Array.isArray(result.metrics) || !result.quality) throw new Error('malformed situational result')
    return { result, canonicalResult }
  } catch {
    throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '情境化测评结果无法读取，请联系管理员', 500)
  }
}

export const situationalAttemptForResponse = (
  row: SituationalAttemptResponseRow,
  snapshot: FrozenSituationalRuntimeSnapshotV1,
  options: {
    replayed?: boolean
    suppressResult?: boolean
    feedbackDeferred?: boolean
    committedResult?: {
      result: SituationalResultV1
      canonicalResult: CanonicalUnitResultEnvelopeV1
    }
  } = {},
) => measureRequestPhaseSync('response.build', () => {
  const stored = row.status === 'COMPLETED' && !options.suppressResult && !options.feedbackDeferred
    ? options.committedResult ?? decodeStoredResult(row)
    : null
  if (row.status === 'COMPLETED' && !options.suppressResult && !options.feedbackDeferred && !stored) {
    throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '情境化测评终态结果缺失，请联系管理员', 500)
  }
  // The public assignment and projected runner definition describe the same
  // frozen attempt. Derive it once within this response, never cache authority.
  const assignment = snapshot.definition.schemaVersion === 2
    && (snapshot.definition.researchAssignment || snapshot.definition.flow.nodes.some(n => n.nodeType === 'SCENE' && n.responseStages))
    ? deriveSituationalAssignment(snapshot.definition, row.id, snapshot.definitionHash)
    : undefined
  return {
    attemptId: row.id,
    attempt: {
      id: row.id,
      compositeAttemptId: row.compositeAttemptId,
      instrumentKey: row.instrumentKey,
      instrumentVersion: row.instrumentVersion,
      attemptNo: row.attemptNo,
      status: row.status,
      ...(snapshot.online && stored ? { taskSatisfaction: onlineSituationalCanonicalTaskSatisfaction(stored.canonicalResult.core), taskSatisfied: onlineSituationalCanonicalTaskSatisfaction(stored.canonicalResult.core) === 'SATISFIED' } : {}),
      deliveryMode: row.deliveryMode,
      runtimeGeneration: row.runtimeGeneration,
      attemptEpoch: row.attemptEpoch,
      progress: row.progress,
      definitionHash: row.definitionHash,
      compiledRuntimeHash: row.compiledRuntimeHash,
      scorerKey: row.scorerKey,
      scoringVersion: row.scoringVersion,
      submissionId: row.submissionId,
      submissionPayloadHash: row.submissionPayloadHash,
      submittedAt: row.submittedAt,
      startedAt: row.startedAt,
      completedAt: row.completedAt,
      totalTime: row.totalTime,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    },
    instrument: { ...instrumentResponse(snapshot),
      ...(assignment && snapshot.definition.schemaVersion === 2 ? {
        assignment,
        definition: assignedSituationalRunnerDefinition(snapshot.definition, assignment),
      } : {}),
    },
    ...(stored ? { result: stored.result.model?.modelKey === 'AUTHOR_KEY_SUM' ? { ...stored.result, metrics: stored.result.metrics.map(({ contributions: _researchOnly, ...metric }) => metric) } : stored.result, canonicalResult: stored.canonicalResult } : {}),
    ...(options.replayed === undefined ? {} : { replayed: options.replayed }),
    ...(options.feedbackDeferred ? { feedbackDeferred: true } : {}),
  }
})

const publishedPackage = (instrumentKey: string, instrumentVersion?: string, available: SituationPackage[] = listSituationPackages()): SituationPackage => {
  const situationPackage = selectPublishedSituationPackage(
    available,
    instrumentKey,
    instrumentVersion,
  )
  if (!situationPackage) {
    throw new InstrumentFinalSubmitError('INSTRUMENT_NOT_AVAILABLE', '情境化测评题包不存在或已停用', 404)
  }
  const validation = validateSituationPackage(situationPackage)
  if (!validation.valid) {
    throw new InstrumentFinalSubmitError('INSTRUMENT_NOT_AVAILABLE', '情境化测评题包未通过运行时校验', 409)
  }
  return situationPackage
}

export const listSituationalInstruments = (available: SituationPackage[] = listSituationPackages()) => available
  .filter((situationPackage) => situationPackage.releaseStatus === 'PUBLISHED')
  .map((situationPackage) => {
    const validation = validateSituationPackage(situationPackage)
    if (!validation.valid) return null
    const runtime = compileSituationRuntime({
      instrumentKey: situationPackage.key,
      instrumentVersion: situationPackage.instrumentVersion,
      definition: situationPackage.definition,
      sourceDefinitionHash: validation.definitionHash,
    })
    const runnerDefinition = runnerSituationRuntimeDefinition(situationPackage.definition)
    return {
      title: situationPackage.definition.source.title,
      key: situationPackage.key,
      version: situationPackage.instrumentVersion,
      releaseStatus: situationPackage.releaseStatus,
      definitionHash: validation.definitionHash,
      compiledRuntimeHash: runtime.compiledRuntimeHash,
      scorerKey: runtime.scorerKey,
      scoringVersion: runtime.scorerVersion,
      sampling: runnerDefinition.sampling,
      definition: runnerDefinition,
      report: participantReport(situationPackage.definition.report),
      referencePolicy: situationPackage.definition.referencePolicy,
      scienceMaturity: resolveSituationalScientificContext(situationPackage)?.scientificMaturity ?? resolveSituationalScientificMaturity(
        situationPackage.key,
        situationPackage.instrumentVersion,
      ),
      scientificContext: currentSituationalScientificProjection(situationPackage),
      runtimeCapabilities: runtime.runtimeCapabilities,
    }
  })
  .filter((entry): entry is NonNullable<typeof entry> => entry !== null)

/** The catalog must not ship every executable scene and report template. */
export const listSituationalInstrumentSummaries = (available: SituationPackage[] = listSituationPackages()) =>
  listSituationalInstruments(available).map(instrument => ({
    title: instrument.title,
    key: instrument.key,
    version: instrument.version,
    releaseStatus: instrument.releaseStatus,
    scienceMaturity: instrument.scienceMaturity,
    sceneCount: instrument.definition.schemaVersion === 2
      ? new Set(instrument.definition.flow.nodes.flatMap(node => node.nodeType === 'SCENE' ? [node.motherSceneKey] : [])).size
      : instrument.definition.scenes.length,
    description: instrument.report.limitations[0] ?? null,
  }))

export const getSituationalInstrument = (instrumentKey: string, instrumentVersion?: string, available?: SituationPackage[]) => {
  const situationPackage = publishedPackage(instrumentKey, instrumentVersion, available)
  const snapshot = freezeSituationalRuntimeAtAttemptStart({
    instrumentKey: situationPackage.key,
    instrumentVersion: situationPackage.instrumentVersion,
    definition: situationPackage.definition,
    ...(situationPackage.online ? { online: situationPackage.online } : {}),
    scientificContext: resolveSituationalScientificContext(situationPackage),
    frozenAt: new Date(0),
  })
  return {
    ...instrumentResponse(snapshot),
    releaseStatus: situationPackage.releaseStatus,
    scientificContext: currentSituationalScientificProjection(situationPackage),
  }
}

export const retainFrozenSituationalAssets = async (
  db: Prisma.TransactionClient,
  attemptId: string,
  snapshot: FrozenSituationalRuntimeSnapshotV1,
): Promise<void> => {
  try {
    await retainAssessmentAssetReferences({
      owner: {
        entityType: ASSESSMENT_FROZEN_RUNTIME_REFERENCE_TYPE,
        entityId: `SITUATIONAL:${attemptId}`,
        field: ASSESSMENT_FROZEN_RUNTIME_MEDIA_FIELD,
      },
      references: snapshot.definition.scenes.flatMap((scene) => situationalAssetReferences(scene.stimulus)),
      db,
    })
  } catch (error) {
    if (error instanceof AssessmentAssetValidationError) {
      throw new InstrumentFinalSubmitError('INSTRUMENT_NOT_AVAILABLE', '情境化视觉内容在冻结时已失效', 409)
    }
    throw error
  }
}

export const startSituationalAttempt = async (userId: string, input: {
  instrumentKey: string
  instrumentVersion?: string
}) => {
  const resolved = await resolveSituationalRelease(input)
  const situationPackage = resolved.situationPackage
  const uploaded = !listSituationPackages().some(p => p.key === input.instrumentKey)
  if (situationPackage.definition.respondentType === 'teacher_self_report') {
    const participant = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } })
    if (participant?.role !== 'TEACHER') throw new InstrumentFinalSubmitError('INSTRUMENT_NOT_AVAILABLE', '该题包仅面向教师参与者', 403)
  }
  await assertSituationalAssetReferencesReady(situationPackage.definition)
  const participantKey = getParticipantKey(userId)
  const snapshot = resolved.snapshot
  const encryptedSnapshot = encryptFrozenSituationalRuntimeSnapshot(snapshot)

  // The partial unique index is the authoritative active-attempt boundary. A
  // losing request returns that row; completed attempts always receive a new
  // attemptNo and can never be reopened.
  for (let retry = 0; retry < 3; retry += 1) {
    const active = await prisma.situationalAttempt.findFirst({
      where: {
        instrumentKey: situationPackage.key,
        instrumentVersion: situationPackage.instrumentVersion,
        participantKey,
        teacherAttemptId: null,
        surveyAttemptId: null,
        compositeAttemptId: null,
        status: 'IN_PROGRESS',
      },
      orderBy: { attemptNo: 'desc' },
      select: SITUATIONAL_ATTEMPT_SELECT,
    })
    if (active) {
      await assertTrainingChildSelected(active)
      const activeSnapshot = decryptFrozenSituationalRuntimeSnapshot(active.runtimeSnapshotEncrypted)
      assertRowMatchesSnapshot(active, activeSnapshot)
      return situationalAttemptForResponse(active, activeSnapshot)
    }
    const latest = await prisma.situationalAttempt.findFirst({
      where: {
        instrumentKey: situationPackage.key,
        instrumentVersion: situationPackage.instrumentVersion,
        participantKey,
        teacherAttemptId: null,
        surveyAttemptId: null,
        compositeAttemptId: null,
      },
      orderBy: { attemptNo: 'desc' },
      select: { attemptNo: true },
    })
    const attemptNo = (latest?.attemptNo ?? 0) + 1
    try {
      const created = await prisma.$transaction(async (db) => {
        if (uploaded) {
          // Serialize new admission with retirement; a prior catalog read is not authority.
          const releases = await db.$queryRaw<Array<{ status: string; definitionHash: string }>>`
            SELECT "status", "definition_hash" AS "definitionHash" FROM "sjt_author_releases"
            WHERE "instrument_key" = ${situationPackage.key}
              AND "instrument_version" = ${situationPackage.instrumentVersion}
            FOR SHARE
          `
          if (releases[0]?.status !== 'PUBLISHED' || releases[0].definitionHash !== resolved.definitionHash) {
            throw new InstrumentFinalSubmitError('INSTRUMENT_NOT_AVAILABLE', '情境化测评题包不存在或已停用', 404)
          }
        }
        const row = await db.situationalAttempt.create({
          data: {
            userId,
            participantKey,
            instrumentKey: situationPackage.key,
            instrumentVersion: situationPackage.instrumentVersion,
            attemptNo,
            status: 'IN_PROGRESS',
            deliveryMode: 'FINAL_ONLY',
            runtimeGeneration: 'UNIFIED_V1',
            attemptEpoch: 1,
            definitionHash: snapshot.definitionHash,
            compiledRuntimeHash: snapshot.compiledRuntimeHash,
            scorerKey: snapshot.scorerKey,
            scoringVersion: snapshot.scoringVersion,
            frozenAt: new Date(snapshot.frozenAt),
            runtimeSnapshotEncrypted: encryptedSnapshot,
            progress: 0,
          },
          select: SITUATIONAL_ATTEMPT_SELECT,
        })
        await retainFrozenSituationalAssets(db, row.id, snapshot)
        return row
      })
      return situationalAttemptForResponse(created, snapshot)
    } catch (error: any) {
      if (error?.code !== 'P2002') throw error
    }
  }
  throw new InstrumentFinalSubmitError('SUBMISSION_ALREADY_IN_PROGRESS', '已有进行中的情境化测评，请继续作答', 409)
}

export const createEmbeddedSituationalAttempt = async (
  db: Prisma.TransactionClient,
  input: {
    userId: string | null
    participantKey: string
    compositeAttemptId: string
    compositeItemId: string
    compositeSlotKey: string
    instrumentKey: string
    instrumentVersion: string
    attemptEpoch: number
  },
  resolved?: ResolvedSituationalRelease,
  educationAttempt?:VerifiedEducationAttempt,
) => {
  const existing = await db.situationalAttempt.findFirst({
    where: {
      compositeAttemptId: input.compositeAttemptId,
      compositeItemId: input.compositeItemId,
    },
    select: SITUATIONAL_ATTEMPT_SELECT,
  })
  if (existing) {
    const existingSnapshot = decryptFrozenSituationalRuntimeSnapshot(existing.runtimeSnapshotEncrypted)
    assertRowMatchesSnapshot(existing, existingSnapshot)
    if (existing.compositeSlotKey !== input.compositeSlotKey) {
      throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '综合测评情境化槽位绑定已变化', 409)
    }
    return { row: existing, snapshot: existingSnapshot }
  }
  const release = resolved ?? await resolveSituationalRelease(input, db, true)
  const { situationPackage, snapshot } = release
  if (situationPackage.key !== input.instrumentKey || situationPackage.instrumentVersion !== input.instrumentVersion) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '情境化测评版本绑定不一致', 409)
  if (situationPackage.definition.respondentType === 'teacher_self_report'&&readVerifiedEducationAttempt(educationAttempt,db,input.compositeAttemptId,input.userId)!=='TEACHER') throw new InstrumentFinalSubmitError('INSTRUMENT_NOT_AVAILABLE', '教师自评题包不能用于学员综合测评', 403)
  await assertSituationalAssetReferencesReady(situationPackage.definition, db)
  const encryptedSnapshot = encryptFrozenSituationalRuntimeSnapshot(snapshot)
  try {
    const row = await db.situationalAttempt.create({
      data: {
        userId: input.userId,
        participantKey: input.participantKey,
        compositeAttemptId: input.compositeAttemptId,
        compositeItemId: input.compositeItemId,
        compositeSlotKey: input.compositeSlotKey,
        instrumentKey: situationPackage.key,
        instrumentVersion: situationPackage.instrumentVersion,
        attemptNo: 1,
        status: 'IN_PROGRESS',
        deliveryMode: 'FINAL_ONLY',
        runtimeGeneration: 'UNIFIED_V1',
        attemptEpoch: input.attemptEpoch,
        definitionHash: snapshot.definitionHash,
        compiledRuntimeHash: snapshot.compiledRuntimeHash,
        scorerKey: snapshot.scorerKey,
        scoringVersion: snapshot.scoringVersion,
        frozenAt: new Date(snapshot.frozenAt),
        runtimeSnapshotEncrypted: encryptedSnapshot,
        progress: 0,
      },
      select: SITUATIONAL_ATTEMPT_SELECT,
    })
    await retainFrozenSituationalAssets(db, row.id, snapshot)
    return { row, snapshot }
  } catch (error: any) {
    if (error?.code !== 'P2002') throw error
    const concurrent = await db.situationalAttempt.findFirst({
      where: { compositeAttemptId: input.compositeAttemptId, compositeItemId: input.compositeItemId },
      select: SITUATIONAL_ATTEMPT_SELECT,
    })
    if (!concurrent) throw error
    const concurrentSnapshot = decryptFrozenSituationalRuntimeSnapshot(concurrent.runtimeSnapshotEncrypted)
    assertRowMatchesSnapshot(concurrent, concurrentSnapshot)
    return { row: concurrent, snapshot: concurrentSnapshot }
  }
}

export const resumeSituationalAttempt = async (attemptId: string, userId: string) => {
  const runtime = await loadSituationalAttemptRuntime(attemptId, userId)
  const feedbackDeferred = runtime.row.status === 'COMPLETED' && Boolean(runtime.row.compositeAttemptId)
    && await isLoadedCompositeParticipantFeedbackDeferred(runtime.row.compositeAttempt)
  const suppressResult = feedbackDeferred || (runtime.row.status === 'COMPLETED'
    && await isRelationalCohortOnlyCompositeAttempt(runtime.row.compositeAttemptId))
  return situationalAttemptForResponse(runtime.row, runtime.snapshot, { suppressResult, feedbackDeferred })
}

export const getSituationalAttemptResult = resumeSituationalAttempt

const readSituationalHistoryRows = async (userId: string) => {
  return prisma.situationalAttempt.findMany({
    where: { userId, compositeAttemptId: null, surveyAttemptId: null, teacherAttemptId: null },
    orderBy: { startedAt: 'desc' },
    take: 100,
    select: SITUATIONAL_ATTEMPT_SELECT,
  })
}

export const listSituationalHistory = async (userId: string) => {
  const rows = await readSituationalHistoryRows(userId)
  return {
    list: rows.map((row) => {
      const snapshot = decryptFrozenSituationalRuntimeSnapshot(row.runtimeSnapshotEncrypted)
      assertRowMatchesSnapshot(row, snapshot)
      return situationalAttemptForResponse(row, snapshot)
    }),
    total: rows.length,
  }
}

/** Frozen history cards retain identity and result checks without runner bodies. */
export const listSituationalHistorySummaries = async (userId: string) => {
  const rows = await readSituationalHistoryRows(userId)
  return { total: rows.length, list: rows.map(row => {
    const snapshot = decryptFrozenSituationalRuntimeSnapshot(row.runtimeSnapshotEncrypted)
    assertRowMatchesSnapshot(row, snapshot)
    const stored = row.status === 'COMPLETED' ? decodeStoredResult(row) : null
    if (row.status === 'COMPLETED' && !stored) throw new InstrumentFinalSubmitError('STALE_ATTEMPT', '情境化测评终态结果缺失，请联系管理员', 500)
    const primary = stored?.result.metrics.find(metric => metric.role === 'primary')
    const context = frozenSituationalScientificProjection(snapshot.scientificContext)
    return {
      attemptId: row.id,
      attempt: { instrumentKey: row.instrumentKey, instrumentVersion: row.instrumentVersion, status: row.status, startedAt: row.startedAt },
      instrument: { title: snapshot.definition.source.title, key: snapshot.instrumentKey, version: snapshot.instrumentVersion,
        scoringVersion: snapshot.scoringVersion, releaseStatus: getSituationPackage(snapshot.instrumentKey, snapshot.instrumentVersion)?.releaseStatus ?? 'RETIRED',
        scientificContext: context },
      hasNarrative: Boolean(stored?.result.narrative),
      primaryMetric: primary ? { label: primary.label, value: primary.value, displayPrecision: primary.displayPrecision } : null,
    }
  }) }
}
