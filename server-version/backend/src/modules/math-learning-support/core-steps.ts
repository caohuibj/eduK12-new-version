import { z } from 'zod'
import type { ControlledStepCommand } from '../student-development/controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { projectMathCoreItem, type MathCoreTask } from './core-materials'
import type { MathCoreTrial } from './core-scoring'

const id = z.string().min(1)
const choice = z.enum(['A', 'B', 'C'])
const ms = z.number().int().nonnegative()
const finished = z.enum(['COMPLETED', 'STOPPED', 'PRACTICE_NOT_UNDERSTOOD'])
const retained = z.object({
  itemId: id,
  outcome: z.enum(['ANSWERED', 'SKIPPED', 'INTERRUPTED']),
  choice: choice.nullable(),
  elapsedMs: ms,
}).strict().refine(trial => (trial.choice !== null) === (trial.outcome === 'ANSWERED'))
export const mathCoreStateSchema = z.object({
  version: z.literal(1),
  bindingHash: id,
  phase: z.enum(['instructions', 'practice', 'practiceFeedback', 'practiceReview', 'formal', 'paused', 'finished']),
  resumePhase: z.enum(['instructions', 'practice', 'practiceFeedback', 'practiceReview', 'formal']).nullable(),
  startsAt: ms,
  lastAt: ms,
  lastInteractionAt: ms,
  visibleAt: ms.nullable(),
  elapsedMs: ms,
  practiceAttempt: z.union([z.literal(1), z.literal(2)]),
  practiceIndex: z.number().int().min(0).max(2),
  practiceChoice: choice.nullable(),
  trials: z.array(retained).max(8),
  endReason: finished.nullable(),
}).strict()
export type MathCoreState = z.infer<typeof mathCoreStateSchema>

const commandSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('answer'), itemId: id, choice }).strict(),
  z.object({ kind: z.literal('skip'), itemId: id }).strict(),
  z.object({ kind: z.enum(['practice', 'next', 'beginFormal', 'retryPractice', 'cannotContinue', 'pause', 'resume', 'stop', 'keepWorking']) }).strict(),
])
const typeMismatch = (): never => { throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION') }

function close(state: MathCoreState, endReason: z.infer<typeof finished>): MathCoreState {
  return { ...state, phase: 'finished', resumePhase: null, visibleAt: null, endReason }
}

function pause(state: MathCoreState, now: number): MathCoreState {
  if (state.phase === 'paused' || state.phase === 'finished') return state
  return {
    ...state, phase: 'paused', resumePhase: state.phase, visibleAt: null,
    elapsedMs: state.elapsedMs + (state.visibleAt === null ? 0 : now - state.visibleAt),
  }
}

function viewFor(task: MathCoreTask, state: MathCoreState, readAloud: boolean, now: number) {
  if (state.phase === 'finished') return null
  if (state.phase === 'formal' || state.phase === 'practice') {
    const practice = state.phase === 'practice'
    const idx = practice ? state.practiceIndex : state.trials.length
    const item = (practice ? task.practice : task.items)[idx]
    if (!item) return typeMismatch()
    return {
      phase: 'mathCoreItem' as const, practice, index: idx + 1,
      count: practice ? task.practice.length : task.items.length,
      idlePrompt: now - state.lastInteractionAt >= 120_000,
      item: projectMathCoreItem(item, readAloud),
    }
  }
  const item = state.phase === 'practiceFeedback' ? task.practice[state.practiceIndex - 1] : null
  return {
    phase: 'mathCoreControl' as const, step: state.phase, canRetry: state.practiceAttempt === 1,
    ...(item ? { feedback: { itemId: item.item_id, choice: state.practiceChoice, answer: item.answer_key, explanation: item.rationale } } : {}),
  }
}

export function advanceMathCore(
  task: MathCoreTask, bindingHash: string, action: ControlledStepCommand,
  stored: Record<string, unknown> | undefined, now: number, neutralReadAloud: boolean,
) {
  const readAloud = neutralReadAloud || task.band === 'K' || task.band === 'P1'
  let state: MathCoreState
  if (!stored) {
    if (action.type !== 'start') return typeMismatch()
    state = { version: 1, bindingHash, phase: 'instructions', resumePhase: null,
      startsAt: now, lastAt: now, lastInteractionAt: now, visibleAt: null, elapsedMs: 0,
      practiceAttempt: 1, practiceIndex: 0, practiceChoice: null, trials: [], endReason: null,
    }
  } else {
    state = mathCoreStateSchema.parse(stored)
    if (state.bindingHash !== bindingHash || state.lastAt > now) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    if (state.visibleAt !== null && now - state.lastInteractionAt >= 300_000)
      state = pause(state, state.lastInteractionAt + 300_000)
    if (action.type === 'commit') state = applyCommand(task, state, commandSchema.parse(action.command), now)
    state = { ...state, lastAt: now }
  }

  if ((state.phase === 'practice' || state.phase === 'formal') && state.visibleAt === null) {
    state = { ...state, visibleAt: now, lastInteractionAt: now }
  }
  return { state, view: viewFor(task, state, readAloud, now) }
}

function applyCommand(task: MathCoreTask, state: MathCoreState, command: z.infer<typeof commandSchema>, now: number): MathCoreState {
  if (state.phase === 'finished') return typeMismatch()
  const nextState = { ...state, lastInteractionAt: now }
  if (command.kind === 'stop') {
    const open = state.phase === 'formal' || state.phase === 'paused' && state.resumePhase === 'formal'
      ? task.items[state.trials.length] : undefined
    return close(open ? { ...nextState, trials: [...state.trials, {
      itemId: open.item_id, choice: null, outcome: 'INTERRUPTED',
      elapsedMs: state.elapsedMs + (state.visibleAt === null ? 0 : now - state.visibleAt),
    }] } : nextState, 'STOPPED')
  }
  if (command.kind === 'pause') return pause(nextState, now)
  if (command.kind === 'resume' && state.phase === 'paused' && state.resumePhase)
    return { ...nextState, phase: state.resumePhase, resumePhase: null }
  if (command.kind === 'keepWorking' && (state.phase === 'formal' || state.phase === 'practice')) return nextState
  if (command.kind === 'practice' && state.phase === 'instructions')
    return { ...nextState, phase: 'practice' }
  if (command.kind === 'next' && state.phase === 'practiceFeedback')
    return { ...nextState, phase: state.practiceIndex === task.practice.length ? 'practiceReview' : 'practice' }
  if (command.kind === 'retryPractice' && state.phase === 'practiceReview' && state.practiceAttempt === 1)
    return { ...nextState, phase: 'practice', practiceAttempt: 2, practiceIndex: 0, practiceChoice: null }
  if (command.kind === 'beginFormal' && state.phase === 'practiceReview')
    return { ...nextState, phase: 'formal', practiceChoice: null }
  if (command.kind === 'cannotContinue' && state.phase === 'practiceReview' && state.practiceAttempt === 2)
    return close(nextState, 'PRACTICE_NOT_UNDERSTOOD')
  if (command.kind !== 'answer' && command.kind !== 'skip') return typeMismatch()

  const recordedChoice = command.kind === 'answer' ? command.choice : null
  if (state.phase === 'practice' && task.practice[state.practiceIndex]?.item_id === command.itemId)
    return { ...nextState, phase: 'practiceFeedback', practiceIndex: state.practiceIndex + 1,
      practiceChoice: recordedChoice, visibleAt: null, elapsedMs: 0 }
  if (state.phase !== 'formal' || state.visibleAt === null || task.items[state.trials.length]?.item_id !== command.itemId)
    return typeMismatch()
  const trial: MathCoreTrial & { outcome: 'ANSWERED' | 'SKIPPED'; elapsedMs: number } = {
    itemId: command.itemId, choice: recordedChoice, outcome: recordedChoice ? 'ANSWERED' : 'SKIPPED',
    elapsedMs: state.elapsedMs + now - state.visibleAt,
  }
  const updated = { ...nextState, trials: [...state.trials, trial], visibleAt: null, elapsedMs: 0 }
  return updated.trials.length === task.items.length ? close(updated, 'COMPLETED') : updated
}
