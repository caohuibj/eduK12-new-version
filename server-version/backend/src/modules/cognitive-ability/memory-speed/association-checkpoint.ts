import { z } from 'zod'
import type { CompositeCheckpointDb } from '../../assessment-runtime/composite-checkpoint.service'
import { advanceControlledCheckpoint, type ControlledSlotBinding } from '../../student-development/controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import type { FrozenCognitiveAbilityBinding } from '../contract/freeze'
import {
  activeAssociationPhases, advanceAssociationPhase, associationPhaseStateSchema, startAssociationPhases, validateAssociationState,
  type ActiveAssociationPhase,
} from './administration'
import { assertControlledMemorySpeedBinding } from './checkpoint'
import { scoreMemorySpeed } from './index'
import { assertMemorySpeedEvidence, type MemorySpeedForm, type VerifiedMemorySpeedEvidence } from './materials'
import { memorySpeedObservationSchema } from './observations'
import { assertMemorySpeedPreflight, memorySpeedHashSchema } from './protocol'

const timestamp = z.number().int().nonnegative().safe()
const stateSchema = z.object({
  phase: z.enum(['active', 'finished']),
  startsAt: timestamp,
  lastAt: timestamp,
  endReason: z.enum(['COMPLETED', 'WITHDRAWN']).nullable(),
  schedule: associationPhaseStateSchema,
  observations: z.array(memorySpeedObservationSchema).max(72),
}).strict()
export type ControlledAssociationState = z.infer<typeof stateSchema>
export const controlledAssociationTranscriptSchema = z.object({
  kind: z.literal('COGNITIVE_ABILITY_ASSOCIATION_V1'),
  bindingHash: memorySpeedHashSchema,
  state: stateSchema,
}).strict()

const trustedPhaseAction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start') }).strict(),
  z.object({ type: z.literal('refresh') }).strict(),
  z.object({ type: z.literal('commit'), command: z.object({
    expectedPhase: z.enum(activeAssociationPhases),
    disposition: z.enum(['submitted', 'withdrawn', 'integrity-failed']),
    observations: z.array(memorySpeedObservationSchema).max(12),
  }).strict() }).strict(),
])
export type TrustedAssociationPhaseAction = z.input<typeof trustedPhaseAction>
const mismatch = () => new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
const deviation = () => new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION')

/**
 * The presenter resolves an authorized phase's observations, presentation and human-rater receipts.
 * This internal command is deliberately separate from participant-facing input schemas.
 */
export function advanceControlledAssociationState(input: {
  form: MemorySpeedForm
  attemptId: string
  prior?: ControlledAssociationState
  action: TrustedAssociationPhaseAction
  now: number
}) {
  const { form, attemptId } = input
  const now = timestamp.parse(input.now)
  const action = trustedPhaseAction.parse(input.action)
  if (form.protocol.taskId !== 'T24' || (!input.prior && action.type !== 'start')) throw mismatch()
  const previous = input.prior ? stateSchema.parse(input.prior) : null
  const schedule = previous ? validateAssociationState(form, attemptId, previous.schedule) : startAssociationPhases(form, attemptId, now)
  if (previous && (now < previous.lastAt || previous.phase === 'finished')) throw deviation()
  let state: ControlledAssociationState = {
    phase: 'active', startsAt: previous?.startsAt ?? now, lastAt: now, endReason: null,
    schedule, observations: previous?.observations ?? [],
  }
  if (action.type === 'commit') {
    const { expectedPhase, disposition, observations } = action.command
    if (((expectedPhase === 'delay-wait' || disposition === 'withdrawn') && observations.length)
      || observations.some(row => row.phase !== expectedPhase)) throw deviation()
    const next = advanceAssociationPhase({ form, attemptId, expectedPhase, disposition, state: schedule, serverNowMs: now })
    const finished = next.phase === 'finished' || next.phase === 'withdrawn'
    state = { ...state, schedule: next, observations: [...state.observations, ...observations],
      phase: finished ? 'finished' : 'active',
      endReason: next.phase === 'finished' ? 'COMPLETED' : next.phase === 'withdrawn' ? 'WITHDRAWN' : null }
    scoreMemorySpeed({ form, observations: state.observations, association: { attemptId, state: state.schedule } })
  }
  const minimumDelay = form.protocol.timing.delayWindowMs![0]
  const readyInMs = state.schedule.phase === 'delay-wait'
    ? Math.max(0, state.schedule.immediateCompletedAtMs! + minimumDelay - now) : null
  return { state, view: { phase: state.schedule.phase, readyInMs, delayStatus: state.schedule.delayStatus } }
}

export function advanceControlledAssociationCheckpoint(db: CompositeCheckpointDb, input: {
  form: MemorySpeedForm
  frozenBinding: FrozenCognitiveAbilityBinding
  evidence: readonly VerifiedMemorySpeedEvidence[]
  preflight: unknown
  binding: ControlledSlotBinding
  seed: string
  action: TrustedAssociationPhaseAction
  expectedRevision: number
  now: Date
}) {
  const { form, frozenBinding } = input
  const action = trustedPhaseAction.parse(input.action)
  assertControlledMemorySpeedBinding(form, frozenBinding)
  return advanceControlledCheckpoint(db, {
    ...input, action,
    advance(stored, now) {
      if (!stored) {
        assertMemorySpeedEvidence(form, input.evidence)
        assertMemorySpeedPreflight(form.protocol, input.preflight)
      }
      const previous = stored ? controlledAssociationTranscriptSchema.parse(stored) : undefined
      if (previous && previous.bindingHash !== frozenBinding.bindingHash) throw mismatch()
      return advanceControlledAssociationState({ form, attemptId: input.binding.attemptId, prior: previous?.state, action, now })
    },
    serialize: state => ({ kind: 'COGNITIVE_ABILITY_ASSOCIATION_V1', bindingHash: frozenBinding.bindingHash, state }),
  })
}

export function scoreControlledAssociationTranscript(form: MemorySpeedForm, bindingHash: string, attemptId: string, raw: unknown) {
  const transcript = controlledAssociationTranscriptSchema.parse(raw)
  const { state } = transcript
  if (transcript.bindingHash !== bindingHash || state.phase !== 'finished' || state.endReason === null) throw mismatch()
  return scoreMemorySpeed({ form, observations: state.observations, association: { attemptId, state: state.schedule } })
}
