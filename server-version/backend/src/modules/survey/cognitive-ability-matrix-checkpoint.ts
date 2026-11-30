import type { Prisma, SurveyCognitiveSession } from '@prisma/client'
import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import { decryptUnifiedRuntimePayload, encryptUnifiedRuntimePayload } from '../assessment-runtime/security'
import { parseFrozenCognitiveAbilityBinding, type FrozenCognitiveAbilityBinding } from '../cognitive-ability/contract/freeze'
import {
  advanceControlledMatrixState, controlledMatrixCheckpointStateSchema, controlledMatrixTranscriptSchema,
  matrixStepCommandSchema, type MatrixStepCommand,
} from '../cognitive-ability/runtime/matrix-checkpoint'
import {
  assertMatrixSessionBinding, resolveControlledMatrixTask, type ControlledMatrixMaterial,
} from '../cognitive-ability/runtime/matrix-material'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'

type MatrixCheckpointDb = Pick<Prisma.TransactionClient, '$queryRaw' | '$executeRaw'>
type MatrixCheckpointSession = Pick<SurveyCognitiveSession,
  'id' | 'projectId' | 'waveId' | 'attemptId' | 'publicationId' | 'slotKey' | 'epoch'
  | 'measurementDigest' | 'status' | 'startedAt' | 'retentionReviewAt'>

const maxRevision = 43
const maxCipherBytes = 65_536
const maxCleanupRows = 100
const activeState = controlledMatrixCheckpointStateSchema.extend({
  phase: z.enum(['practice', 'formal']),
  endReason: z.null(),
})
const checkpointState = z.object({
  schemaVersion: z.literal(1),
  sessionScopeHash: z.string().regex(/^[0-9a-f]{64}$/),
  revision: z.number().int().min(1).max(maxRevision),
  state: activeState,
}).strict()

export class SurveyMatrixCheckpointError extends Error {
  constructor(readonly statusCode: 400 | 409, readonly code: 'MATRIX_SCOPE_MISMATCH' | 'MATRIX_CHECKPOINT_CONFLICT'
    | 'MATRIX_CHECKPOINT_EXPIRED' | 'MATRIX_STEP_INVALID') {
    super(code)
  }
}

function scopeMismatch(): never {
  throw new SurveyMatrixCheckpointError(409, 'MATRIX_SCOPE_MISMATCH')
}

function conflict(): never {
  throw new SurveyMatrixCheckpointError(409, 'MATRIX_CHECKPOINT_CONFLICT')
}

function expired(): never {
  throw new SurveyMatrixCheckpointError(409, 'MATRIX_CHECKPOINT_EXPIRED')
}

function invalidStep(): never {
  throw new SurveyMatrixCheckpointError(400, 'MATRIX_STEP_INVALID')
}

export function assertSurveyAdultR01Binding(raw: unknown): FrozenCognitiveAbilityBinding {
  let binding: FrozenCognitiveAbilityBinding | null
  try { binding = parseFrozenCognitiveAbilityBinding(raw) } catch { return scopeMismatch() }
  if (!binding) return scopeMismatch()
  const identity = binding.assignedConfigIdentity
  if (resolveControlledMatrixTask(identity.testType, identity.engineVersion, identity.scoringVersion) !== 'R01'
    || identity.profile !== 'research' || binding.taskId !== 'R01' || binding.productId !== 'ENMR'
    || binding.entryType !== 'SURVEY' || binding.assessorMode !== 'SELF' || binding.deviceMode !== 'DESKTOP'
    || !['A5', 'A6', 'A7'].includes(binding.ageBand)
    || binding.calibrationVersion !== null || binding.normVersion !== null || binding.compositeVersion !== null) return scopeMismatch()
  return binding
}

function readStoredState(row: { stateHash: string; stateCipher: string; revision: number }, sessionScopeHash: string) {
  if (Buffer.byteLength(row.stateCipher, 'utf8') > maxCipherBytes) return scopeMismatch()
  try {
    const stored = checkpointState.parse(decryptUnifiedRuntimePayload(row.stateCipher))
    if (canonicalHash(stored) !== row.stateHash || stored.sessionScopeHash !== sessionScopeHash
      || stored.revision !== row.revision) return scopeMismatch()
    return stored.state
  } catch { return scopeMismatch() }
}

/** Run under the existing parent authority and attempt locks. The scope comes
 * from the saved Survey session and compiled release. A terminal reply is consumed
 * by the server's immutable FINAL writer in this same transaction. */
export async function advanceSurveyCognitiveAbilityMatrixCheckpoint(
  db: MatrixCheckpointDb,
  input: {
    session: MatrixCheckpointSession
    binding: FrozenCognitiveAbilityBinding
    material: ControlledMatrixMaterial
    action: MatrixStepCommand
    expectedRevision: number
    now: Date
    expiresAt: Date
    researchTimingItemIds?: ReadonlySet<string>
  },
) {
  const { session, material, now, expectedRevision } = input
  const binding = assertSurveyAdultR01Binding(input.binding)
  if (session.epoch !== 1 || session.status !== 'IN_PROGRESS' || !/^[0-9a-f]{64}$/.test(session.measurementDigest)
    || material.form.kind !== 'ENMR_FIXED' || material.form.eligibility.use !== 'REVIEWED_PILOT'
    || material.form.eligibility.mode !== 'choice' || material.form.eligibility.band !== binding.ageBand) return scopeMismatch()
  try { assertMatrixSessionBinding('R01', material, binding) } catch { return scopeMismatch() }
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision > maxRevision) return invalidStep()
  const command = matrixStepCommandSchema.safeParse(input.action)
  if (!command.success) return invalidStep()
  const action = command.data
  if (action.type === 'commit' && action.command.type === 'answer'
    && (!('optionId' in action.command.answer) || action.command.constructionEvents !== undefined)) return invalidStep()

  const start = session.startedAt.getTime()
  const expiresAt = session.retentionReviewAt
  const deadline = Math.min(input.expiresAt.getTime(), expiresAt.getTime())
  if (!Number.isFinite(start) || !Number.isFinite(deadline) || !Number.isFinite(now.getTime())
    || now.getTime() < start || now.getTime() >= deadline) return expired()
  const sessionScopeHash = canonicalHash({
    sessionId: session.id, projectId: session.projectId, waveId: session.waveId, attemptId: session.attemptId,
    publicationId: session.publicationId, slotKey: session.slotKey, epoch: session.epoch,
    measurementDigest: session.measurementDigest, bindingHash: binding.bindingHash,
  })
  const [row] = await db.$queryRaw<Array<{
    projectId: string; waveId: string; attemptId: string; publicationId: string; slotKey: string
    epoch: number; measurementDigest: string; bindingHash: string; stateHash: string; stateCipher: string
    revision: number; expiresAt: Date
  }>>`
    SELECT project_id AS "projectId", wave_id AS "waveId", attempt_id AS "attemptId",
      publication_id AS "publicationId", slot_key AS "slotKey", epoch, measurement_digest AS "measurementDigest",
      binding_hash AS "bindingHash", state_hash AS "stateHash", state_cipher AS "stateCipher", revision,
      expires_at AS "expiresAt"
    FROM survey_cognitive_ability_matrix_checkpoints
    WHERE session_id = ${session.id}
  `
  if (row && (row.projectId !== session.projectId || row.waveId !== session.waveId || row.attemptId !== session.attemptId
    || row.publicationId !== session.publicationId || row.slotKey !== session.slotKey || row.epoch !== session.epoch
    || row.measurementDigest !== session.measurementDigest || row.bindingHash !== binding.bindingHash)) return scopeMismatch()
  if (row && row.expiresAt <= now) return expired()
  if (action.type === 'refresh' && !row) return { revision: 0, view: null, transcript: null }
  if (action.type !== 'refresh' && expectedRevision !== (row?.revision ?? 0)) return conflict()
  if (action.type === 'commit' && !row) return conflict()
  const prior = row ? readStoredState(row, sessionScopeHash) : undefined
  if (prior && (prior.startsAt < start || prior.lastAt >= row.expiresAt.getTime())) return scopeMismatch()

  let next: ReturnType<typeof advanceControlledMatrixState>
  try {
    next = advanceControlledMatrixState(material, prior, action, now.getTime(), input.researchTimingItemIds)
  } catch (cause) {
    if (cause instanceof StudentDevelopmentProtocolError) {
      if (cause.code === 'PROTOCOL_DEVIATION') return invalidStep()
      return scopeMismatch()
    }
    throw cause
  }
  // Refresh can recover the current revision after a reload. An already
  // initiated START returns the same view only with the matching revision.
  if (row && action.type !== 'commit') {
    return { revision: row.revision, view: next.view, transcript: null }
  }
  const revision = (row?.revision ?? 0) + 1
  if (revision > maxRevision) return conflict()

  if (next.state.phase === 'finished') {
    const transcript = controlledMatrixTranscriptSchema.parse({
      kind: 'COGNITIVE_ABILITY_MATRIX_V1', bindingHash: binding.bindingHash, state: next.state,
    })
    return { revision, view: next.view, transcript }
  }

  const envelope = checkpointState.parse({ schemaVersion: 1, sessionScopeHash, revision, state: next.state })
  const stateHash = canonicalHash(envelope)
  const stateCipher = encryptUnifiedRuntimePayload(envelope)
  if (Buffer.byteLength(stateCipher, 'utf8') > maxCipherBytes) return scopeMismatch()
  const changed = row
    ? await db.$executeRaw`
      UPDATE survey_cognitive_ability_matrix_checkpoints
      SET revision = ${revision}, state_hash = ${stateHash}, state_cipher = ${stateCipher}
      WHERE session_id = ${session.id} AND revision = ${row.revision} AND expires_at > ${now}
    `
    : await db.$executeRaw`
      INSERT INTO survey_cognitive_ability_matrix_checkpoints (
        session_id, project_id, wave_id, attempt_id, publication_id, slot_key, epoch,
        measurement_digest, binding_hash, state_hash, state_cipher, revision, expires_at
      )
      SELECT id, project_id, wave_id, attempt_id, publication_id, slot_key, epoch,
        measurement_digest, ${binding.bindingHash}, ${stateHash}, ${stateCipher}, ${revision}, ${expiresAt}
      FROM survey_cognitive_sessions
      WHERE id = ${session.id} AND project_id = ${session.projectId} AND wave_id = ${session.waveId}
        AND attempt_id = ${session.attemptId} AND publication_id = ${session.publicationId}
        AND slot_key = ${session.slotKey} AND epoch = ${session.epoch} AND measurement_digest = ${session.measurementDigest}
        AND status = 'IN_PROGRESS' AND started_at <= ${now} AND retention_review_at = ${expiresAt}
      ON CONFLICT (session_id) DO NOTHING
    `
  if (changed !== 1) return conflict()
  return { revision, view: next.view, transcript: null }
}

/** Call after inserting the canonical Survey FINAL in the same transaction.
 * A lost CAS rolls the result insert back with the unchanged active checkpoint. */
export async function clearSurveyCognitiveAbilityMatrixCheckpoint(
  db: Pick<MatrixCheckpointDb, '$executeRaw'>, session: MatrixCheckpointSession, expectedRevision: number,
) {
  const changed = await db.$executeRaw`
    DELETE FROM survey_cognitive_ability_matrix_checkpoints
    WHERE session_id = ${session.id} AND project_id = ${session.projectId} AND wave_id = ${session.waveId}
      AND attempt_id = ${session.attemptId} AND publication_id = ${session.publicationId}
      AND slot_key = ${session.slotKey} AND epoch = ${session.epoch}
      AND measurement_digest = ${session.measurementDigest} AND revision = ${expectedRevision}
      AND EXISTS (
        SELECT 1 FROM survey_cognitive_results result
        WHERE result.session_id = ${session.id} AND result.project_id = ${session.projectId}
          AND result.wave_id = ${session.waveId} AND result.attempt_id = ${session.attemptId}
          AND result.publication_id = ${session.publicationId} AND result.slot_key = ${session.slotKey}
          AND result.epoch = ${session.epoch} AND result.measurement_digest = ${session.measurementDigest}
      )
  `
  if (changed !== 1) return conflict()
}

/** Bounded cleanup in the existing Survey expiry job. Locked transitions are
 * skipped so cleanup never blocks an active FINAL transaction. */
export function cleanupExpiredSurveyCognitiveAbilityMatrixCheckpoints(
  db: Pick<MatrixCheckpointDb, '$executeRaw'>, now = new Date(),
) {
  return db.$executeRaw`
    WITH expired AS (
      SELECT session_id FROM survey_cognitive_ability_matrix_checkpoints
      WHERE expires_at <= ${now}
      ORDER BY expires_at, session_id
      LIMIT ${maxCleanupRows}
      FOR UPDATE SKIP LOCKED
    )
    DELETE FROM survey_cognitive_ability_matrix_checkpoints checkpoint
    USING expired WHERE checkpoint.session_id = expired.session_id
  `
}
