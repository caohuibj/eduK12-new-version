import { z } from 'zod'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import { controlledReasoningForm, type ControlledReasoningMaterial, type ControlledReasoningTask } from './material'
import { reasoningObservationSchema, scoreReasoningItems } from './scoring'

const time = z.number().int().safe().nonnegative()
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const endReason = z.enum(['COMPLETED', 'WITHDRAWN', 'INSTRUCTION_NOT_MET'])
const audioClock = z.object({
  playCount: z.union([z.literal(1), z.literal(2)]),
  startedAt: time,
  endedAt: time.nullable(),
  clipMs: z.number().int().min(1).max(120_000),
}).strict()
type AudioClock = z.infer<typeof audioClock>
const storedObservation = z.object({
  presentedAt: time, answeredAt: time, observation: reasoningObservationSchema, audio: audioClock.optional(),
}).strict()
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
  // An earlier deployed transcript remains readable. New captures always have playback receipts.
  audioProtocolFrom: time.max(30).optional(),
  audio: audioClock.optional(),
  audioInterrupted: z.literal(true).optional(),
  endReason: endReason.nullable(),
}).strict()
type State = z.infer<typeof storedState>

export const storedReasoningCheckpointTranscript = z.object({
  kind: z.literal('COGNITIVE_ABILITY_REASONING_V1'),
  bindingHash: digest,
  state: storedState,
}).strict()
export const controlledReasoningTranscriptSchema = storedReasoningCheckpointTranscript.extend({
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
    z.object({ type: z.literal('audio-start'), itemId: z.string().min(1).max(160) }).strict(),
    z.object({ type: z.literal('audio-end'), itemId: z.string().min(1).max(160) }).strict(),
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
  delete state.audio
  delete state.audioInterrupted
}

function stepAudio(form: Form, current: AudioClock | undefined, action: 'audio-start' | 'audio-end', itemId: string, now: number): AudioClock {
  const clipMs = form.audioDuration(itemId)
  if (action === 'audio-start') {
    if (current && (current.endedAt === null || current.playCount !== 1)) throw deviation()
    return { playCount: current ? 2 : 1, startedAt: now, endedAt: null, clipMs }
  }
  if (!current || current.endedAt !== null || current.clipMs !== clipMs || now - current.startedAt < clipMs) throw deviation()
  return { ...current, endedAt: now }
}

type Observation = z.infer<typeof reasoningObservationSchema>
const requiresPlayedAudio = (observation: Observation) =>
  observation.status !== 'MISSING' || observation.reason === 'DID_NOT_HEAR'

function normalizeAudioObservation(observation: Observation, audio: AudioClock | undefined, now: number): Observation {
  const { durationMs: _clientDuration, repeated: _clientRepeated, ...answer } = observation
  const endedAt = audio?.endedAt ?? null
  if (requiresPlayedAudio(observation) && endedAt === null) throw deviation()
  return { ...answer, repeated: audio?.playCount === 2, ...(endedAt !== null && { durationMs: now - endedAt }) }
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
  if (form.taskId === 'T10') state.audioProtocolFrom ??= state.observations.length
  let practiceFeedback: 'correct' | 'incorrect' | 'repeat' | null = null
  let keepCurrentAudio = false
  if (action.type === 'commit') {
    if (state.phase === 'finished') throw deviation()
    const command = action.command
    if (command.type === 'withdraw') {
      finish(state, 'WITHDRAWN')
    } else if (command.type === 'audio-start' || command.type === 'audio-end') {
      if (form.taskId !== 'T10' || state.audioInterrupted || state.presentedAt === null
        || expectedItem(form, state).privateItem.itemId !== command.itemId)
        throw deviation()
      state.audio = stepAudio(form, state.audio, command.type, command.itemId, now)
      keepCurrentAudio = true
    } else {
      const { privateItem } = expectedItem(form, state)
      const { observation, demonstratedUnderstanding } = command
      const presentedAt = state.presentedAt
      if (presentedAt === null || observation.itemId !== privateItem.itemId
        || (observation.durationMs !== undefined && observation.durationMs > now - presentedAt + 1000)) throw deviation()
      const audio = state.audio
      if (state.audioInterrupted && requiresPlayedAudio(observation)) throw deviation()
      const recorded = form.taskId === 'T10' ? normalizeAudioObservation(observation, audio, now) : observation
      const result = scoreReasoningItems({ taskId: form.taskId, items: [privateItem], observations: [recorded] })
      state.position++
      state.presentedAt = null
      delete state.audio
      delete state.audioInterrupted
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
        state.observations.push({ observation: recorded, presentedAt, answeredAt: now, ...(audio && { audio }) })
        if (state.position === form.formalViews.length) finish(state, 'COMPLETED')
      }
    }
  }
  state.lastAt = now
  const current = state.phase === 'finished' ? null : expectedItem(form, state)
  const previouslyPresented = state.presentedAt !== null
  if (current && !previouslyPresented) state.presentedAt = now
  if (current && form.taskId === 'T10' && previouslyPresented && !keepCurrentAudio) state.audioInterrupted = true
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
      assets: current && (!previouslyPresented || form.taskId !== 'T10' || keepCurrentAudio) ? form.activeAssets(current.item.itemId) : {},
      endReason: state.endReason,
      assessorMode: form.binding.assessorMode,
    },
  }
}

function validAudioEvidence(capture: z.infer<typeof storedObservation>, clipMs: number | undefined) {
  const { audio, observation, presentedAt, answeredAt } = capture
  if (!audio) return !requiresPlayedAudio(observation) && !observation.repeated && observation.durationMs === undefined
  return clipMs === audio.clipMs && audio.startedAt >= presentedAt && audio.startedAt <= answeredAt
    && observation.repeated === (audio.playCount === 2) && (audio.endedAt === null
      ? !requiresPlayedAudio(observation) && observation.durationMs === undefined
      : audio.endedAt >= audio.startedAt + audio.clipMs && audio.endedAt <= answeredAt
        && observation.durationMs === answeredAt - audio.endedAt)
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
    || state.presentedAt !== null || state.audio !== undefined || state.audioInterrupted !== undefined || state.lastAt < state.startsAt
    || (state.audioProtocolFrom !== undefined && (task !== 'T10' || state.audioProtocolFrom > state.observations.length))
    || state.observations.some((capture, index) => {
      const item = items[index]
      const requiresProof = state.audioProtocolFrom !== undefined && index >= state.audioProtocolFrom
      return requiresProof && item?.taskId === 'T10'
        ? !validAudioEvidence(capture, material.assets[item.audioAssetId]?.durationMs)
        : capture.audio !== undefined
    })
    || (state.endReason === 'COMPLETED' && state.observations.length !== items.length)
    || (state.endReason === 'INSTRUCTION_NOT_MET' && state.observations.length !== 0)
    || state.observations.length > items.length
    || state.observations.some((capture, index) => capture.observation.itemId !== items[index]?.itemId
      || (capture.observation.durationMs !== undefined && capture.observation.durationMs > capture.answeredAt - capture.presentedAt + 1000)
      || capture.presentedAt < (state.observations[index - 1]?.answeredAt ?? state.startsAt)
      || capture.answeredAt < capture.presentedAt || capture.answeredAt > state.lastAt)) throw mismatch()
  return scoreReasoningItems({ taskId: task, items, observations: state.observations.map(entry => entry.observation), reviews })
}
