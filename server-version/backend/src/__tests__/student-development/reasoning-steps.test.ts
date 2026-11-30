import { describe, expect, it } from 'vitest'
import type { ControlledStepCommand } from '../../modules/student-development/controlled-checkpoint'
import { freezeReasoningPlan } from '../../modules/student-development/reasoning/protocol'
import { advanceReasoningSteps, type ReasoningStepState } from '../../modules/student-development/reasoning/steps'
import { syntheticReasoningBank as bank } from './fixtures/reasoning-synthetic'

const plan = freezeReasoningPlan(bank, { task: 'G01', band: 'G46', form: 'A', seed: 's3-unit', caseBinding: 'f'.repeat(64) }, 'G_A')

function harness() {
  let state: ReasoningStepState | undefined
  let result: ReturnType<typeof advanceReasoningSteps>
  let now = 0
  const send = (action: ControlledStepCommand, elapsed = 1) => {
    now += elapsed
    result = advanceReasoningSteps(bank, plan, state, action, now)
    state = result.state
    return result
  }
  const commit = (command: object, elapsed?: number) => send({ type: 'commit', command }, elapsed)
  const answer = (choice = 'A') => {
    if (result.view?.phase !== 'reasoningItem') throw new Error('Fixture expected the current item')
    return commit({ kind: 'answer', choice, itemId: result.view.item.id })
  }
  const practice = (choice: string) => {
    for (let i = 0; i < 4; i++) {
      answer(choice)
      commit({ kind: 'continue' })
    }
    return result
  }
  return { send, commit, answer, practice }
}

describe('S3 School reasoning step gates', () => {
  it('requires understanding after one repeat and excludes independent training trials from formal evidence', () => {
    const learner = harness()
    expect(() => learner.commit({ kind: 'beginFormal' })).toThrow('PROTOCOL_DEVIATION')
    learner.send({ type: 'start' })
    expect(() => learner.commit({ kind: 'beginFormal' })).toThrow('PROTOCOL_DEVIATION')
    expect(learner.practice('B').view).toMatchObject({ step: 'retryPractice' })
    learner.commit({ kind: 'continue' })
    expect(learner.practice('B')).toMatchObject({ view: null,
      state: { observations: [], phase: 'finished', endReason: 'PRACTICE_NOT_UNDERSTOOD' } })
  })
  it('locks canonical choices with no formal feedback and stops exposing an interrupted item', () => {
    const learner = harness()
    learner.send({ type: 'start' })
    expect(learner.practice('A').view).toMatchObject({ step: 'ready', total: 12 })
    const first = learner.commit({ kind: 'beginFormal' })
    expect(first.view).toMatchObject({ practice: false })
    expect(JSON.stringify(first.view)).not.toMatch(/"key"|ruleCoefficients|encoding/)
    expect(() => learner.commit({ kind: 'answer', itemId: plan.formal[1].id, choice: 'A' })).toThrow('PROTOCOL_DEVIATION')
    expect(learner.answer().view).toMatchObject({ step: 'between', practiceFeedback: null })
    learner.commit({ kind: 'continue' })
    expect(learner.commit({ kind: 'focusLoss' })).toMatchObject({ view: { step: 'paused' },
      state: { observations: [{ itemId: plan.formal[0].id, choice: 'A' },
        { itemId: plan.formal[1].id, choice: null, omission: 'FOCUS_LOSS' }] } })
    expect(learner.commit({ kind: 'continue' }, 30 * 60_000).view).toMatchObject({ item: { id: plan.formal[2].id } })
    expect(learner.send({ type: 'start' })).toMatchObject({ view: null,
      state: { endReason: 'RESTART_REQUIRED', observations: [{ itemId: plan.formal[0].id },
        { itemId: plan.formal[1].id }, { itemId: plan.formal[2].id, omission: 'INTERRUPTED' }] } })
  })
  it('records late item and task deadlines as omissions and separates voluntary pause', () => {
    const learner = harness()
    learner.send({ type: 'start' })
    learner.practice('A')
    learner.commit({ kind: 'beginFormal' })
    const expire = learner.commit({ kind: 'answer', itemId: plan.formal[0].id, choice: 'A' }, 60_000)
    expect(expire.state.observations).toMatchObject([{ choice: null, omission: 'TIMEOUT' }])
    expect(learner.commit({ kind: 'pause' }).view).toMatchObject({ step: 'paused' })
    learner.commit({ kind: 'continue' }, 700_000)
    const end = learner.commit({ kind: 'timeout' }, 720_000)
    expect(end).toMatchObject({ view: null, state: { endReason: 'TASK_TIME_LIMIT' } })
    expect(end.state.observations).toHaveLength(2)
  })
})
