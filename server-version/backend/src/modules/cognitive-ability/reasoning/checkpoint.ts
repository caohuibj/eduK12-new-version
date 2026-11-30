import { z } from 'zod'
import type { CompositeCheckpointDb } from '../../assessment-runtime/composite-checkpoint.service'
import { advanceControlledCheckpoint, type ControlledSlotBinding } from '../../student-development/controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import type { FrozenCognitiveAbilityBinding } from '../contract/freeze'
import { controlledReasoningForm, type ControlledReasoningMaterial, type ControlledReasoningTask } from './material'
import { reasoningObservationSchema, scoreReasoningItems } from './scoring'

const time = z.number().int().safe().nonnegative()
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const endReason = z.enum(['COMPLETED', 'WITHDRAWN', 'INSTRUCTION_NOT_MET'])
const storedObservation = z.object({ presentedAt: time, answeredAt: time, observation: reasoningObservationSchema }).strict()
const storedState = z.object({
  formHash: digest,
  phase: z.enum(['practice', 'formal', 'finished']),
  startsAt: time,
  lastAt: time,
  presentedAt: time.nullable(),
  position: time.max(30),
  practiceRound: z.union([z.literal(0), z.literal(1)]),
  passed: time.max(6),
  observations: z.array(storedObservation).max(30),
  endReason: endReason.nullable(),
}).strict()
type State = z.infer<typeof storedState>

const storedTranscript = z.object({
  kind: z.literal('COGNITIVE_ABILITY_REASONING_V1'),
  bindingHash: digest,
  state: storedState,
}).strict()
export const controlledReasoningTranscriptSchema = storedTranscript.extend({
  state: storedState.extend({ phase: z.literal('finished'), endReason }),
})
export type ControlledReasoningTranscript = z.infer<typeof controlledReasoningTranscriptSchema>

export const reasoningStepCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start') }).strict(),
  z.object({ type: z.literal('refresh') }).strict(),
  z.object({ type: z.literal('commit'), command: z.discriminatedUnion('type', [
    z.object({
      type: z.literal('observe'), observation: reasoningObservationSchema, demonstratedUnderstanding: z.boolean().optional(),
    }).strict(),
    z.object({ type: z.literal('withdraw') }).strict(),
  ]) }).strict(),
])
export type ReasoningStepCommand = z.input<typeof reasoningStepCommandSchema>
type Form = ReturnType<typeof controlledReasoningForm>
const deviation = () => new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION')
const mismatch = () => new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')

function expectedItem(form: Form, state: State) {
  const item = state.phase === 'practice' ? form.practiceViews[state.position] : form.formalViews[state.position]
  const privateItem = item && form.items.get(item.itemId)
  if (!privateItem) throw mismatch()
  return { item, privateItem }
}

function finish(state: State, reason: NonNullable<State['endReason']>) {
  state.phase = 'finished'
  state.endReason = reason
  state.presentedAt = null
}

export function advanceControlledReasoningState(
  form: Form, prior: State | undefined, raw: ReasoningStepCommand, now: number, verifiedExaminer: boolean,
) {
  const action = reasoningStepCommandSchema.parse(raw)
  if (form.binding.assessorMode === 'EXAMINER' && !verifiedExaminer) throw mismatch()
  if ((!prior && action.type === 'commit') || (prior && (prior.formHash !== form.binding.formVersion.sha256 || now < prior.lastAt))) {
    throw mismatch()
  }
  const state: State = prior ? { ...prior, observations: [...prior.observations] } : {
    formHash: form.binding.formVersion.sha256, phase: 'practice', startsAt: now, lastAt: now,
    presentedAt: null, position: 0, practiceRound: 0, passed: 0, observations: [], endReason: null,
  }
  let practiceFeedback: 'correct' | 'incorrect' | 'repeat' | null = null
  if (action.type === 'commit') {
    if (state.phase === 'finished') throw deviation()
    const command = action.command
    if (command.type === 'withdraw') {
      finish(state, 'WITHDRAWN')
    } else {
      const { privateItem } = expectedItem(form, state)
      const { observation, demonstratedUnderstanding } = command
      const presentedAt = state.presentedAt
      if (presentedAt === null || observation.itemId !== privateItem.itemId
        || (observation.durationMs !== undefined && observation.durationMs > now - presentedAt + 1000)) throw deviation()
      const result = scoreReasoningItems({ taskId: form.taskId, items: [privateItem], observations: [observation] })
      state.position++
      state.presentedAt = null
      if (state.phase === 'practice') {
        const requiresJudgment = ['T01', 'T02', 'T03', 'T04'].includes(form.taskId) && result.quality.status === 'PENDING_REVIEW'
        if (demonstratedUnderstanding !== undefined && (!['T01', 'T02', 'T03', 'T04'].includes(form.taskId) || !verifiedExaminer)) throw deviation()
        if (requiresJudgment && demonstratedUnderstanding === undefined) throw deviation()
        const correct = requiresJudgment ? demonstratedUnderstanding === true : result.raw.ratio === 1
        state.passed += Number(correct)
        practiceFeedback = correct ? 'correct' : 'incorrect'
        if (state.position === form.practiceViews.length) {
          state.position = 0
          if (state.passed === form.practiceViews.length) state.phase = 'formal'
          else if (state.practiceRound === 0) {
            state.practiceRound = 1
            state.passed = 0
            practiceFeedback = 'repeat'
          } else finish(state, 'INSTRUCTION_NOT_MET')
        }
      } else {
        if (demonstratedUnderstanding !== undefined) throw deviation()
        state.observations.push({ observation, presentedAt, answeredAt: now })
        if (state.position === form.formalViews.length) finish(state, 'COMPLETED')
      }
    }
  }
  state.lastAt = now
  const current = state.phase === 'finished' ? null : expectedItem(form, state)
  const previouslyPresented = state.presentedAt !== null
  if (current && !previouslyPresented) state.presentedAt = now
  return {
    state,
    view: {
      kind: 'cognitiveAbilityReasoning' as const,
      phase: state.phase,
      position: state.position,
      count: state.phase === 'practice' ? form.practiceViews.length : form.formalViews.length,
      practiceFeedback,
      item: current?.item ?? null,
      // Refresh may resume untimed visual responses. It does not reissue an audio exposure.
      assets: current && !(previouslyPresented && form.taskId === 'T10') ? form.activeAssets(current.item.itemId) : {},
      endReason: state.endReason,
      assessorMode: form.binding.assessorMode,
    },
  }
}

export function advanceReasoningCheckpoint(db: CompositeCheckpointDb, input: {
  task: ControlledReasoningTask
  reasoningBinding: FrozenCognitiveAbilityBinding
  material: ControlledReasoningMaterial
  binding: ControlledSlotBinding
  seed: string
  action: ReasoningStepCommand
  expectedRevision: number
  now: Date
  verifiedExaminer: boolean
}) {
  const { task, material, reasoningBinding, action, verifiedExaminer } = input
  const form = controlledReasoningForm(task, material, reasoningBinding)
  return advanceControlledCheckpoint(db, {
    ...input,
    advance(stored, now) {
      const prior = stored ? storedTranscript.parse(stored) : undefined
      if (prior && prior.bindingHash !== reasoningBinding.bindingHash) throw mismatch()
      return advanceControlledReasoningState(form, prior?.state, action, now, verifiedExaminer)
    },
    serialize: state => ({ kind: 'COGNITIVE_ABILITY_REASONING_V1', bindingHash: reasoningBinding.bindingHash, state }),
  })
}

export function scoreControlledReasoningTranscript(
  task: ControlledReasoningTask, material: ControlledReasoningMaterial, raw: unknown,
  bindingHash?: string, reviews?: readonly unknown[],
) {
  const transcript = controlledReasoningTranscriptSchema.parse(raw)
  const { state } = transcript
  const itemsById = new Map(material.bank.entries.map(({ item }) => [item.itemId, item]))
  const items = material.formalItemIds.map(id => itemsById.get(id))
  if (state.formHash !== material.config.formSha256 || (bindingHash && transcript.bindingHash !== bindingHash)
    || state.presentedAt !== null || state.lastAt < state.startsAt
    || (state.endReason === 'COMPLETED' && state.observations.length !== items.length)
    || (state.endReason === 'INSTRUCTION_NOT_MET' && state.observations.length !== 0)
    || state.observations.length > items.length
    || state.observations.some((capture, index) => capture.observation.itemId !== items[index]?.itemId
      || (capture.observation.durationMs !== undefined && capture.observation.durationMs > capture.answeredAt - capture.presentedAt + 1000)
      || capture.presentedAt < (state.observations[index - 1]?.answeredAt ?? state.startsAt)
      || capture.answeredAt < capture.presentedAt || capture.answeredAt > state.lastAt)) throw mismatch()
  return scoreReasoningItems({ taskId: task, items, observations: state.observations.map(entry => entry.observation), reviews })
}
