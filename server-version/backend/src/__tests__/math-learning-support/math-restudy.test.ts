import { describe, expect, it } from 'vitest'
import { loadMathLearningBank } from '../../modules/math-learning-support/learning-materials'
import { advanceMathRestudy, projectMathRestudyFeedback, type MathRestudyFeedbackOpened } from '../../modules/math-learning-support/restudy-steps'
import { scoreMathRestudy } from '../../modules/math-learning-support/restudy-scoring'
import type { ControlledStepCommand } from '../../modules/student-development/controlled-checkpoint'

const suite = process.env.MATH_SUPPORT_PRIVATE_BANK_DIRECTORY ? describe : describe.skip
const zone = 'Asia/Shanghai'
function activity(form = 'a') {
  const source = loadMathLearningBank().get('ml_math_p1_' + form + '_restudy')
  if (source?.test_type !== 'ml_math_restudy') throw new Error('Wrong fixture material')
  let now = Date.parse('2026-11-29T15:40:00Z')
  let result = advanceMathRestudy(source, 'binding', zone, { type: 'start' }, undefined, now)
  const step = (action: ControlledStepCommand, ms = 10) => {
    const proposed = advanceMathRestudy(source, 'binding', zone, action, result.state, now += ms)
    result = proposed
    return result.view
  }
  const commit = (command: Record<string, unknown>, ms?: number) => step({ type: 'commit', command }, ms)
  const start = () => {
    commit({ kind: 'startPractice' })
    for (const practice of source.practice) {
      commit({ kind: 'answer', itemId: practice.item_id, optionKey: practice.answer_key })
      commit({ kind: 'nextPractice' })
    }
    return commit({ kind: 'beginRound' })
  }
  function readCards(count: number) {
    for (let index = 0; index < count; index++) {
      const view = result.view
      if (view?.phase !== 'mathRestudyStudy') throw new Error('Wrong card state')
      expect(view.index).toBe(index + 1)
      commit({ kind: 'completeCard', cardToken: view.cardToken, visibleMs: 6_000 }, 6_000)
    }
  }
  function answerSet(items: typeof source.rounds[number]['pretest'], correct: number, skipIndex = -1) {
    for (const [index, item] of items.entries()) {
      if (index === skipIndex) commit({ kind: 'skip', itemId: item.item_id })
      else commit({ kind: 'answer', itemId: item.item_id, optionKey: index < correct
        ? item.answer_key : item.options.find(option => option.key !== item.answer_key)!.key })
    }
  }
  return { source, start, step, commit, readCards, answerSet, current: () => result, now: () => now }
}

suite('school math restudy pilot', () => {
  it('checks round feedback boundaries, fixed exposure and matched gain using the pack gold values', () => {
    const { source, start, step, commit, readCards, answerSet, current, now } = activity()
    const [self, assigned] = source.rounds
    expect(start()).toMatchObject({ phase: 'mathRestudyStudy', round: 1, remainingMs: 6_000 })
    const detail = { kind: 'viewFeedback', round: 1, itemId: self.pretest[8].item_id }
    expect(() => commit(detail)).toThrow(expect.objectContaining({ code: 'PRETEST_NOT_COMPLETE' }))
    readCards(12)
    answerSet(self.pretest, 6)
    expect(current().view).toMatchObject({ phase: 'mathRestudyFeedback', condition: 'self', count: 4 })
    expect(JSON.stringify(current().view)).not.toMatch(/"(correctText|answer_key|rationale)"/)
    expect(() => commit({ ...detail, round: 2 })).toThrow(expect.objectContaining({ code: 'FEEDBACK_UNAVAILABLE', statusCode: 404 }))
    const opened = commit(detail) as MathRestudyFeedbackOpened
    expect(projectMathRestudyFeedback(source, current().state, opened, now())).toMatchObject({
      itemId: self.pretest[8].item_id, correctText: self.pretest[8].answer_text,
    })
    commit({ kind: 'startRestudy', round: 1, indices: [6, 7, 8, 0] })
    expect(() => projectMathRestudyFeedback(source, current().state, opened, now())).toThrow(expect.objectContaining({ code: 'FEEDBACK_CLOSED' }))
    readCards(4)
    answerSet(self.posttest, 9)
    expect(current().view).toEqual({ phase: 'mathRestudyControl', step: 'round_break' })
    expect(step({ type: 'refresh' }, 30_000)).toEqual({ phase: 'mathRestudyControl', step: 'round_break' })
    commit({ kind: 'resumeRound' })
    readCards(12)
    answerSet(assigned.pretest, 7)
    expect(current().view).toMatchObject({ phase: 'mathRestudyFeedback', condition: 'assigned' })
    const assignedItem = assigned.pretest[0]
    const assignedDetail = commit({ kind: 'viewFeedback', round: 2, itemId: assignedItem.item_id }) as MathRestudyFeedbackOpened
    expect(projectMathRestudyFeedback(source, current().state, assignedDetail, now()).correctText).toBe(assignedItem.answer_text)
    expect(() => commit({ kind: 'startRestudy', round: 2, indices: [0, 1, 2, 3] })).toThrow('PROTOCOL_DEVIATION')
    commit({ kind: 'startRestudy', round: 2 })
    expect(current().state.rounds[1].selected).toEqual(assigned.assigned_indices_zero_based)
    readCards(4)
    answerSet(assigned.posttest, 9)
    const { state } = current()
    expect(state).toMatchObject({ phase: 'finished', endReason: 'COMPLETED' })
    expect(JSON.stringify(state)).not.toMatch(/"(correctText|answer_key|rationale)"/)
    const facts = scoreMathRestudy(source, state.rounds, zone)
    expect(facts).toMatchObject({
      self: { pairedN: 12, pairedGainPp: 25, weakN: 6, selectedWeakN: 3, weakSelectionCoverage: 0.75 },
      assigned: { pairedN: 12, pairedGainPp: 16.666666666666668, feedbackViews: 1 },
      gainDifferencePp: 8.333333333333332,
    })
    const crossDay = structuredClone(state.rounds)
    crossDay[1].startedAt = Date.parse('2026-11-29T16:01:00Z')
    crossDay[1].endedAt = Date.parse('2026-11-29T16:05:00Z')
    expect(scoreMathRestudy(source, crossDay, zone)).toMatchObject({
      crossDay: true, gainDifferencePp: null, self: { pairedGainPp: 25 }, assigned: { pairedGainPp: 16.666666666666668 },
    })
    const disturbed = structuredClone(state.rounds)
    disturbed[0].restudy[0].clientVisibleMs = 3_000
    expect(scoreMathRestudy(source, disturbed, zone)).toMatchObject({
      gainDifferencePp: null, self: { pairedGainPp: null, preAccuracy: 0.5, postAccuracy: 0.75 },
    })
  })

  it('preserves explicit skips after an interrupted exposure and stops the active round at the allotted time', () => {
    const { source, start, step, commit, answerSet, current } = activity('b')
    const [first] = source.rounds
    start()
    expect(step({ type: 'start' })).toMatchObject({ phase: 'mathRestudyQuestion', step: 'pretest', index: 1 })
    answerSet(first.pretest, 10, 1)
    const skipped = first.pretest[1]
    const opened = commit({ kind: 'viewFeedback', round: 1, itemId: skipped.item_id }) as MathRestudyFeedbackOpened
    expect(projectMathRestudyFeedback(source, current().state, opened, current().state.lastAt)).toMatchObject({
      status: 'SKIPPED', selectedText: null, correctText: skipped.answer_text,
    })
    commit({ kind: 'startRestudy', round: 1 })
    expect(commit({ kind: 'interrupt' })).toMatchObject({ phase: 'mathRestudyQuestion', step: 'posttest', index: 1 })
    expect(step({ type: 'refresh' }, 1_200_000)).toBeNull()
    const { state } = current()
    expect(state).toMatchObject({ endReason: 'SEGMENT_TIME_LIMIT' })
    expect(state.rounds[0]).toMatchObject({ learningExposureValid: false, restudyExposureValid: false, completed: false,
      post: [expect.objectContaining({ status: 'SEGMENT_TIME_LIMIT' }), ...Array(11).fill(expect.objectContaining({ status: 'NOT_REACHED' }))] })
    expect(scoreMathRestudy(source, state.rounds, zone)).toMatchObject({
      assigned: { pairedGainPp: null, preValid: 11, postValid: 0, postAccuracy: null }, gainDifferencePp: null,
    })
  })
})
