import { z } from 'zod'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import { projectMemorySpeedStep, type ActiveAssociationPhase } from './administration'
import {
  advanceControlledAssociationState, controlledAssociationStateSchema,
  type ControlledAssociationState, type TrustedAssociationPhaseAction,
} from './association-checkpoint'
import { controlledMemorySpeedCommandSchema, type ControlledMemorySpeedCommand } from './checkpoint'
import type { MemorySpeedForm } from './materials'
import { memorySpeedObservationSchema, type MemorySpeedObservation } from './observations'
import { memorySpeedHashSchema } from './protocol'

const time = z.number().int().nonnegative().safe()
const mismatch = () => new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
const deviation = () => new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION')
const END_REASONS = ['COMPLETED', 'WITHDRAWN', 'INSTRUCTION_NOT_MET'] as const

export const associationDeliveryStateSchema = z.object({
  phase: z.enum(['active', 'finished']),
  startsAt: time,
  lastAt: time,
  endReason: z.enum(END_REASONS).nullable(),
  lane: z.enum(['practice', 'formal']),
  step: z.enum(['waiting', 'studying', 'responding']),
  practiceRound: z.union([z.literal(0), z.literal(1)]),
  practiceCorrect: z.number().int().min(0).max(6),
  position: z.number().int().min(0).max(12),
  readyAt: time,
  issuedAt: time.nullable(),
  observations: z.array(memorySpeedObservationSchema).max(12),
  association: controlledAssociationStateSchema,
}).strict()
export type AssociationDeliveryState = z.infer<typeof associationDeliveryStateSchema>
export const nativeAssociationDeliveryTranscriptSchema = z.object({
  kind: z.literal('COGNITIVE_ABILITY_ASSOCIATION_DELIVERY_V1'),
  bindingHash: memorySpeedHashSchema,
  formHash: memorySpeedHashSchema,
  state: associationDeliveryStateSchema,
}).strict()

export const supportsNativeAssociationDelivery = (form: MemorySpeedForm) =>
  form.protocol.taskId === 'T24' && ['word-choice', 'picture-choice'].includes(form.protocol.mode)

function activePhase(state: ControlledAssociationState): ActiveAssociationPhase {
  const phase = state.schedule.phase
  if (phase === 'finished' || phase === 'withdrawn') throw deviation()
  return phase
}

export function advanceNativeAssociationDelivery(input: {
  form: MemorySpeedForm
  attemptId: string
  now: number
  action: ControlledMemorySpeedCommand
  previous?: AssociationDeliveryState
}) {
  const { form, attemptId } = input
  const now = time.parse(input.now)
  const action = controlledMemorySpeedCommandSchema.parse(input.action)
  const prior = input.previous
  if (!supportsNativeAssociationDelivery(form) || (!prior && action.type !== 'start')
    || (prior && (prior.phase === 'finished' || prior.lastAt > now || prior.association.schedule.attemptId !== attemptId
      || prior.association.schedule.formHash !== form.formHash))) throw mismatch()
  const newAssociation = () => advanceControlledAssociationState({ form, attemptId, action: { type: 'start' }, now }).state
  const state: AssociationDeliveryState = prior ? { ...prior, observations: [...prior.observations] } : {
    phase: 'active', startsAt: now, lastAt: now, endReason: null, lane: 'practice', step: 'waiting',
    practiceRound: 0, practiceCorrect: 0, position: 0, readyAt: now, issuedAt: null, observations: [], association: newAssociation(),
  }
  const { presentationMs, isiMs } = form.protocol.timing
  const studyDuration = presentationMs!
  const gap = isiMs!
  let practiceFeedback: 'correct' | 'incorrect' | 'retry' | null = null

  const phaseAdvance = (
    expectedPhase: ActiveAssociationPhase,
    disposition: 'submitted' | 'withdrawn' | 'integrity-failed',
    observations: MemorySpeedObservation[] = [],
  ) => {
    const action: TrustedAssociationPhaseAction = { type: 'commit', command: { expectedPhase, disposition, observations } }
    state.association = advanceControlledAssociationState({ form, attemptId, prior: state.association, action, now }).state
  }
  const isTraining = () => state.lane === 'practice' || activePhase(state.association).startsWith('training-')
  const items = () => state.lane === 'practice' ? form.practice : form.items
  const current = () => {
    const item = items()[state.position]
    if (item && item.kind !== 'association') throw mismatch()
    return item
  }
  const stop = (reason: typeof END_REASONS[number]) => {
    if (reason !== 'COMPLETED') phaseAdvance(activePhase(state.association), 'withdrawn')
    state.phase = 'finished'
    state.endReason = reason
  }
  const resetDelivery = (readyAt: number) => {
    state.step = 'waiting'
    state.readyAt = readyAt
    state.issuedAt = null
  }
  const completeFormalPhase = () => {
    phaseAdvance(activePhase(state.association), 'submitted', state.observations)
    state.position = 0
    state.observations = []
    if (state.association.phase === 'finished') stop('COMPLETED')
    else if (activePhase(state.association) === 'delay-wait') {
      const [minimum] = form.protocol.timing.delayWindowMs!
      resetDelivery(now + minimum)
    }
  }
  const nextTrial = (observation: MemorySpeedObservation, correct = false) => {
    state.position++
    resetDelivery(now)
    if (state.lane === 'practice') {
      state.practiceCorrect += Number(correct)
      practiceFeedback = correct ? 'correct' : 'incorrect'
      if (state.position === items().length) {
        if (state.practiceCorrect === items().length) {
          state.lane = 'formal'
          state.association = newAssociation()
        } else if (state.practiceRound === 1) stop('INSTRUCTION_NOT_MET')
        else { state.practiceRound = 1; practiceFeedback = 'retry' }
        state.position = 0
        state.practiceCorrect = 0
      }
    } else {
      state.observations.push(observation)
      if (state.position === items().length) {
        if (isTraining()) {
          const fullRound = items().length * (studyDuration + gap) - gap
          state.readyAt = Math.max(now, state.association.schedule.phaseStartedAtMs + fullRound)
        } else completeFormalPhase()
      }
    }
  }
  const noResponse = (status: 'INVALID_TECH' | 'SKIPPED', reason: string) => {
    const item = current()
    if (!item) throw deviation()
    nextTrial({ status, reason, itemId: item.itemId,
      ...(state.lane === 'formal' ? { phase: activePhase(state.association) as Exclude<ActiveAssociationPhase, 'delay-wait'> } : {}),
      ...(state.issuedAt === null ? {} : { presentedAtMs: state.issuedAt }) })
  }

  if ((action.type === 'refresh' || action.type === 'start') && prior && state.step === 'studying') {
    noResponse('INVALID_TECH', 'exposure-interrupted-by-refresh')
  } else if (action.type === 'present') {
    if (state.step !== 'waiting' || now < state.readyAt || activePhase(state.association) === 'delay-wait') throw deviation()
    if (state.lane === 'formal' && state.position === form.items.length) completeFormalPhase()

    if (state.phase === 'active' && activePhase(state.association) !== 'delay-wait') {
      if (!current()) throw deviation()
      if (isTraining() && state.issuedAt === null) {
        state.step = 'studying'
        state.issuedAt = now
      } else {
        state.step = 'responding'
        state.issuedAt ??= now
      }
    }
  } else if (action.type === 'commit') {
    const move = action.command
    const item = current()
    if (move.type === 'withdraw') {
      if (move.itemId !== (item?.itemId ?? form.items[0].itemId)) throw deviation()
      stop('WITHDRAWN')
    } else if (move.type === 'begin-delayed') {
      if (!item || move.itemId !== item.itemId || state.lane !== 'formal' || state.step !== 'waiting'
        || activePhase(state.association) !== 'delay-wait' || now < state.readyAt) throw deviation()
      phaseAdvance('delay-wait', 'submitted')
      state.step = 'responding'
      state.issuedAt = now
    } else if (!item || move.itemId !== item.itemId || activePhase(state.association) === 'delay-wait') throw deviation()
    else if (move.type === 'exposed') {
      if (state.step !== 'studying' || state.issuedAt === null) throw deviation()
      if (move.observedMs < studyDuration - 35 || move.observedMs > studyDuration + 100
        || now - state.issuedAt < studyDuration) noResponse('INVALID_TECH', 'presentation-timing')
      else {
        state.step = 'waiting'
        state.readyAt = now + gap
      }
    } else if (move.type === 'interrupted') noResponse('INVALID_TECH', move.reason)
    else if (move.type === 'skip' && state.step === 'responding') noResponse('SKIPPED', 'declined')
    else if (move.type === 'response' && state.step === 'responding' && move.response.kind === 'association') {
      const expectedPhase = activePhase(state.association) as Exclude<ActiveAssociationPhase, 'delay-wait'>
      const choices = expectedPhase === 'recognition' ? item.recognitionChoices : item.recallChoices
      const answer = move.response.responseId
      if (!choices?.some(choice => choice.meaningId === answer)) throw deviation()
      nextTrial({
        status: 'VALID', itemId: item.itemId, phase: expectedPhase, presentedAtMs: state.issuedAt!, responseAtMs: now,
        response: { kind: 'association', responseId: answer },
      }, answer === item.meaningId)
    } else throw deviation()
  }

  state.lastAt = now
  const delayedWait = state.phase === 'active' && activePhase(state.association) === 'delay-wait'
  const projected = state.phase === 'finished' || !current() ? null : projectMemorySpeedStep({
    form, delivery: { formHash: form.formHash, lane: state.lane, itemIndex: state.position,
      part: state.step === 'waiting' ? { kind: 'wait', ...(state.issuedAt === null ? {} : { visualPause: 'blank' }) }
        : state.step === 'studying' ? { kind: 'present', index: 0 } : { kind: 'respond' } },
    association: { attemptId, state: state.association.schedule },
  })
  return { state, view: {
    step: projected, taskId: 'T24' as const, sectionChanged: false,
    beforeItem: state.step === 'waiting' && state.issuedAt === null,
    stepKey: [state.lane, state.practiceRound, state.association.schedule.phase, state.position, state.step, state.issuedAt === null ? 'before-exposure' : 'exposed'].join('/'),
    practiceFeedback, endReason: state.endReason, readyInMs: state.phase === 'active' && state.step === 'waiting' ? Math.max(0, state.readyAt - now) : null,
    remainingMs: null, associationPhase: state.association.schedule.phase,
    delayedWait,
  } }
}
