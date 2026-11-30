import { describe, expect, it } from 'vitest'
import { loadMathLearningBank } from '../../modules/math-learning-support/learning-materials'
import { advanceMathMonitor, scoreMathMonitor } from '../../modules/math-learning-support/monitor-steps'
import type { ControlledStepCommand } from '../../modules/student-development/controlled-checkpoint'

const suite = process.env.MATH_SUPPORT_PRIVATE_BANK_DIRECTORY ? describe : describe.skip
function material() {
  const row = loadMathLearningBank().get('ml_math_p1_a_monitor')
  if (row?.test_type !== 'ml_math_monitor') throw new Error('Wrong fixture material')
  return row
}
function activity() {
  const source = material()
  let now = 1_000
  let state = advanceMathMonitor(source, 'binding', { type: 'start' }, undefined, now)
  const step = (action: ControlledStepCommand, time = 10) => {
    state = advanceMathMonitor(source, 'binding', action, state.state, now += time)
    return state.view
  }
  const commit = (command: Record<string, unknown>) => step({ type: 'commit', command })
  function practice(correct = true) {
    for (const item of source.practice) {
      commit({ kind: 'answer', itemId: item.item_id, optionKey: correct ? item.answer_key : item.options.find(option => option.key !== item.answer_key)!.key })
      commit({ kind: 'next' })
    }
  }
  return { source, step, commit, practice, state: () => state.state }
}

suite('school math monitoring pilot', () => {
  it('withholds rule input and answer choices until a judgment is locked and matches the pack gold values', () => {
    const { source, step, commit, practice, state } = activity()
    commit({ kind: 'practice' })
    practice()
    expect(commit({ kind: 'beginStudy' })).toMatchObject({ phase: 'mathMonitorStudy', index: 1, remainingMs: 12_000 })
    expect(step({ type: 'refresh' }, 5_000)).toMatchObject({ phase: 'mathMonitorStudy', index: 1, remainingMs: 7_000 })
    step({ type: 'refresh' }, 7_000)
    for (let index = 1; index < 8; index++) step({ type: 'refresh' }, 12_000)
    let view = step({ type: 'refresh' }, 10_000)
    const chances = [100, 75, 50, 25, 0, 50, 75, 25]
    const correctness = [true, true, true, false, false, true, false, false]
    for (const [index, item] of source.test_items.entries()) {
      expect(view).toMatchObject({ phase: 'mathMonitorJudgment', options: [0, 25, 50, 75, 100] })
      expect(view).not.toHaveProperty('item')
      expect(JSON.stringify(view)).not.toMatch(/"(input|answer_key|rule_text|choices)"/)
      expect(commit({ kind: 'judge', itemId: item.item_id, value: chances[index] })).toMatchObject({
        phase: 'mathMonitorAnswer', item: { itemId: item.item_id, prompt: item.prompt },
      })
      view = commit({ kind: 'answer', itemId: item.item_id,
        optionKey: correctness[index] ? item.answer_key : item.options.find(option => option.key !== item.answer_key)!.key })
    }
    expect(view).toBeNull()
    expect(scoreMathMonitor(source, state().rows, state().exposureValid)).toMatchObject({
      validAnswers: 8, correctAnswers: 4, pairedN: 8, accuracy: 0.5, brier: 0.15625, biasPP: 0, absoluteErrorPP: 31.25, auc: 0.84375,
      examples: [{ index: 1, p: 1, correct: true }, { index: 2, p: 0.75, correct: true }],
    })
    expect(scoreMathMonitor(source, state().rows.slice(0, 5), true).brier).toBeNull()
    expect(scoreMathMonitor(source, state().rows.slice(0, 6), true).brier).not.toBeNull()
    expect(scoreMathMonitor(source, state().rows, false)).toMatchObject({
      accuracy: 0.5, brier: null, biasPP: null, absoluteErrorPP: null, auc: null,
    })
    const allCorrect = state().rows.map((row, index) => ({ ...row,
      answer: { optionKey: source.test_items[index].answer_key, status: 'ANSWERED' as const, elapsedMs: 10 },
    }))
    expect(scoreMathMonitor(source, allCorrect, true)).toMatchObject({ accuracy: 1, auc: null })
    expect(scoreMathMonitor(source, [], true)).toMatchObject({ accuracy: null, brier: null, auc: null })
  })

  it('cannot reopen a previously presented study card and keeps accuracy after an unpaired answer', () => {
    const { source, step, commit, practice, state } = activity()
    commit({ kind: 'practice' })
    practice()
    commit({ kind: 'beginStudy' })
    expect(step({ type: 'start' })).toMatchObject({ phase: 'mathMonitorRest', interrupted: true })
    expect(step({ type: 'refresh' }, 10_000)).toMatchObject({ phase: 'mathMonitorJudgment' })
    const first = source.test_items[0]
    expect(commit({ kind: 'skipJudgment', itemId: first.item_id })).toMatchObject({ phase: 'mathMonitorAnswer' })
    commit({ kind: 'answer', itemId: first.item_id, optionKey: first.answer_key })
    expect(commit({ kind: 'stop' })).toBeNull()
    expect(scoreMathMonitor(source, state().rows, state().exposureValid)).toMatchObject({
      validAnswers: 1, pairedN: 0, accuracy: 1, brier: null, exposureValid: 0,
    })
  })

  it('allows at most one practice retry and stops after the exercise remains misunderstood', () => {
    const { commit, practice, state } = activity()
    commit({ kind: 'practice' })
    practice(false)
    expect(commit({ kind: 'repeatPractice' })).toMatchObject({ phase: 'mathMonitorAnswer', practice: true })
    practice(false)
    expect(commit({ kind: 'cannotContinue' })).toBeNull()
    expect(state()).toMatchObject({ endReason: 'PRACTICE_NOT_UNDERSTOOD', exposureValid: false, rows: [] })
  })
})
