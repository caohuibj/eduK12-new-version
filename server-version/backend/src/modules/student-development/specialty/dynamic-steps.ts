import { z } from 'zod'
import type { ControlledStepCommand } from '../controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../private-bank'
import { projectDynamicItem, specialtyChoice, type DynamicItem, type SpecialtyBank } from './materials'
import type { DynamicPlan } from './objective-plans'
import { guidedObservation, isDynamicObjectivePhase, objectiveObservation, type ObjectiveObservation } from './objective-scoring'

const clock = z.number().int().nonnegative()
export const dynamicState = z.object({
  phase: z.enum(['practice', 'practiceReview', 'transition', 'objective', 'demo', 'guided', 'guidedReview', 'finished']),
  planHash: z.string().length(64),
  startsAt: clock, lastAt: clock, visibleAt: clock.nullable(), formalStartedAt: clock.nullable(), demoStartedAt: clock.nullable(),
  endReason: z.enum(['COMPLETED', 'TASK_TIME_LIMIT', 'STOPPED', 'INTERRUPTED', 'RESTART_REQUIRED', 'GUIDANCE_INCOMPLETE']).nullable(),
  stageIndex: z.number().int().min(0).max(4), itemIndex: z.number().int().min(0).max(6),
  records: z.object({ PRE: z.array(objectiveObservation).max(6), NEAR: z.array(objectiveObservation).max(6),
    FAR: z.array(objectiveObservation).max(6), DELAY: z.array(objectiveObservation).max(6) }).strict(),
  guided: z.array(guidedObservation).max(4),
}).strict()
export type DynamicState = z.infer<typeof dynamicState>

const answer = z.object({ kind: z.literal('answer'), itemId: z.string().max(80), choice: specialtyChoice }).strict()
const command = z.union([answer, z.object({ kind: z.enum(['next', 'skip', 'hint', 'stop', 'timeout', 'focusLoss', 'practiceDone']) }).strict()])
const fail = (): never => { throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION') }

const nowLimit = (plan: DynamicPlan, state: DynamicState, now: number) =>
  state.formalStartedAt === null ? plan.maxMs : Math.max(0, plan.maxMs - (now - state.formalStartedAt))
const end = (state: DynamicState, endReason: NonNullable<DynamicState['endReason']>): DynamicState =>
  ({ ...state, phase: 'finished', endReason, visibleAt: null })
const currentStage = (plan: DynamicPlan, state: DynamicState) => plan.stages[state.stageIndex]
function itemAt(bank: SpecialtyBank, plan: DynamicPlan, state: DynamicState): DynamicItem {
  const key = currentStage(plan, state).ids[state.itemIndex]
  const current = bank.G04.find(item => item.id === key)
  return current ?? fail()
}

function nextItem(state: DynamicState, plan: DynamicPlan): DynamicState {
  const stage = currentStage(plan, state)
  if (state.itemIndex + 1 < stage.ids.length) {
    return { ...state, phase: state.phase === 'guidedReview' ? 'guided' : state.phase,
      itemIndex: state.itemIndex + 1, visibleAt: null }
  }
  if (state.stageIndex + 1 >= plan.stages.length) return end(state, 'COMPLETED')
  if (stage.stage === 'GUIDED' && !state.guided.some(row => row.completed)) return end(state, 'GUIDANCE_INCOMPLETE')
  return { ...state, phase: 'transition', stageIndex: state.stageIndex + 1, itemIndex: 0, visibleAt: null }
}

function openStage(state: DynamicState, plan: DynamicPlan, now: number): DynamicState {
  const stage = currentStage(plan, state).stage
  return { ...state, phase: stage === 'DEMO' ? 'demo' : stage === 'GUIDED' ? 'guided' : 'objective',
    formalStartedAt: state.formalStartedAt ?? now, demoStartedAt: stage === 'DEMO' ? now : state.demoStartedAt, visibleAt: null }
}

function guidedEntry(state: DynamicState, item: DynamicItem) {
  return state.guided[state.itemIndex] ?? { itemId: item.id, attempts: [], maxHint: 0 as const, completed: false, elapsedMs: 0 }
}
function withGuided(state: DynamicState, row: DynamicState['guided'][number]) {
  const guided = [...state.guided]
  guided[state.itemIndex] = row
  return { ...state, guided }
}

function demoRemaining(plan: DynamicPlan, state: DynamicState, now: number) {
  const remainingPages = currentStage(plan, state).ids.length - state.itemIndex - 1
  return Math.max(0, plan.demoMs - (now - (state.demoStartedAt ?? now)) - remainingPages * plan.demoMinimumMs)
}
function draw(bank: SpecialtyBank, plan: DynamicPlan, state: DynamicState, now: number) {
  if (state.phase === 'finished') return { state, view: null }
  if (state.phase === 'practice' || state.phase === 'practiceReview' || state.phase === 'transition') {
    return { state, view: { kind: 'dynamicControl' as const, screen: state.phase,
      stage: currentStage(plan, state).stage, domain: plan.config.domain } }
  }
  const item = itemAt(bank, plan, state)
  const stage = currentStage(plan, state)
  const visibleAt = state.visibleAt ?? now
  const clocked = { ...state, visibleAt }
  const left = (duration: number) => Math.max(0, Math.min(nowLimit(plan, state, now), duration - (now - visibleAt)))
  const base = { index: state.itemIndex + 1, total: stage.ids.length, domain: plan.config.domain, stage: stage.stage }
  if (state.phase === 'demo') {
    return { state: clocked, view: { ...base, kind: 'dynamicDemo' as const,
      // These locked examples constitute the scripted teaching stage.
      item: projectDynamicItem(item),
      instruction: item.domain === 'S'
        ? '把输入看成第一、第二、第三三个符号。输出依次为第二个符号、第一和第三个编号相加后除以 5 的余数所对应的符号、以及第一个符号。'
        : '把第一个数乘 2，再加第二个数与 ' + (item.form === 'A' ? '1' : '3') + '。以 7 为一圈，取最终落在 0 到 6 的位置。',
      solution: item.options.find(option => option.id === item.key)!.value,
      notBeforeMs: Math.max(0, plan.demoMinimumMs - (now - visibleAt)), timeLeftMs: Math.min(demoRemaining(plan, state, now), nowLimit(plan, state, now)) } }
  }
  if (state.phase === 'guided' || state.phase === 'guidedReview') {
    const record = guidedEntry(state, item)
    const last = record.attempts[record.attempts.length - 1]
    const solution = state.phase === 'guidedReview' ? item.options.find(option => option.id === item.key)!.value : null
    return { state: clocked, view: { ...base, kind: 'dynamicGuided' as const, item: projectDynamicItem(item),
      reviewing: state.phase === 'guidedReview', timeLeftMs: nowLimit(plan, state, now),
      hints: item.stimulus.hints.slice(0, record.maxHint), tries: record.attempts.length,
      lastWasCorrect: last ? last.choice === item.key : null, solution } }
  }
  return { state: clocked, view: { ...base, kind: 'dynamicObjective' as const,
    item: projectDynamicItem(item), timeLeftMs: left(plan.itemMs) } }
}

function recordObjective(bank: SpecialtyBank, plan: DynamicPlan, state: DynamicState, now: number,
  choice: ObjectiveObservation['choice'], omission?: ObjectiveObservation['omission'],
) {
  const stage = currentStage(plan, state).stage
  if (!isDynamicObjectivePhase(stage) || state.visibleAt === null) return fail()
  const item = itemAt(bank, plan, state)
  if (choice && !item.options.some(option => option.id === choice)) return fail()
  const record: ObjectiveObservation = { itemId: item.id, choice, elapsedMs: now - state.visibleAt, ...(omission ? { omission } : {}) }
  const updated = { ...state, records: { ...state.records, [stage]: [...state.records[stage], record] } }
  return nextItem(updated, plan)
}

export function advanceDynamicSteps(bank: SpecialtyBank, plan: DynamicPlan, stored: DynamicState | undefined,
  action: ControlledStepCommand, nowMs: number,
) {
  if (stored && stored.planHash !== plan.planHash) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  if (!stored && action.type !== 'start') return fail()
  const now = Math.max(stored?.lastAt ?? nowMs, nowMs)
  let state: DynamicState = stored ? { ...stored, lastAt: now } : { planHash: plan.planHash,
    phase: plan.config.visit === 'INITIAL' ? 'practice' : 'objective', stageIndex: 0, itemIndex: 0,
    startsAt: now, lastAt: now, visibleAt: null, demoStartedAt: null, formalStartedAt: plan.config.visit === 'INITIAL' ? null : now,
    endReason: null, records: { PRE: [], NEAR: [], FAR: [], DELAY: [] }, guided: [] }
  const cmd = action.type === 'commit' ? command.parse(action.command) : null
  const restarted = stored && (action.type === 'refresh' || action.type === 'start')
  const overdue = nowLimit(plan, state, now) === 0
  const timedOut = state.phase === 'objective' && state.visibleAt !== null && now - state.visibleAt >= plan.itemMs
  if (restarted || cmd?.kind === 'stop' || cmd?.kind === 'focusLoss' || overdue) {
    if (state.phase === 'objective' && state.visibleAt !== null) {
      state = recordObjective(bank, plan, state, now, null, overdue || timedOut ? 'TIMEOUT'
        : cmd?.kind === 'focusLoss' ? 'FOCUS_LOSS' : 'INTERRUPTED')
    }
    return draw(bank, plan, end(state, restarted ? 'RESTART_REQUIRED' : overdue ? 'TASK_TIME_LIMIT'
      : cmd?.kind === 'focusLoss' ? 'INTERRUPTED' : 'STOPPED'), now)
  }
  if (timedOut) return draw(bank, plan, recordObjective(bank, plan, state, now, null, 'TIMEOUT'), now)
  if (!cmd) return draw(bank, plan, state, now)
  if (state.phase === 'practice' && cmd.kind === 'practiceDone') {
    state = { ...state, phase: 'practiceReview' }
  } else if ((state.phase === 'practiceReview' || state.phase === 'transition') && cmd.kind === 'next') {
    state = openStage(state, plan, now)
  } else if (state.phase === 'objective') {
    if (cmd.kind === 'timeout') return draw(bank, plan, state, now)
    if (cmd.kind !== 'answer' && cmd.kind !== 'skip') return fail()
    const item = itemAt(bank, plan, state)
    if (cmd.kind === 'answer' && cmd.itemId !== item.id) return fail()
    state = recordObjective(bank, plan, state, now, cmd.kind === 'answer' ? cmd.choice : null,
      cmd.kind === 'skip' ? 'SKIPPED' : undefined)
  } else if (state.phase === 'demo') {
    if (state.visibleAt === null || !['next', 'timeout'].includes(cmd.kind)) return fail()
    const elapsed = now - state.visibleAt
    if (cmd.kind === 'next' && elapsed < plan.demoMinimumMs) return fail()
    if (cmd.kind === 'next' || demoRemaining(plan, state, now) === 0)
      state = elapsed >= plan.demoMinimumMs ? nextItem(state, plan) : end(state, 'INTERRUPTED')
  } else if (state.phase === 'guided') {
    const item = itemAt(bank, plan, state)
    const prior = guidedEntry(state, item)
    if (state.visibleAt === null) return fail()
    const elapsedMs = now - state.visibleAt
    if (cmd.kind === 'hint' && prior.maxHint < 3) {
      const maxHint = (prior.maxHint + 1) as 1 | 2 | 3
      state = withGuided(state, { ...prior, maxHint, elapsedMs })
    } else if (cmd.kind === 'answer' && cmd.itemId === item.id && prior.attempts.length < 4) {
      const attempts = [...prior.attempts, { choice: cmd.choice, level: prior.maxHint }]
      const reviewing = item.key === cmd.choice || attempts.length === 4
      state = withGuided({ ...state, phase: reviewing ? 'guidedReview' : 'guided' },
        { ...prior, attempts, elapsedMs, completed: reviewing })
    } else if (cmd.kind === 'skip') {
      state = withGuided({ ...state, phase: 'guidedReview' }, { ...prior, elapsedMs, completed: false })
    } else return fail()
  } else if (state.phase === 'guidedReview' && cmd.kind === 'next') {
    state = nextItem(state, plan)
  } else return fail()
  return draw(bank, plan, state, now)
}
