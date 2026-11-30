import { advanceMathCore, type MathCoreState } from '../../modules/math-learning-support/core-steps'
import { expect, it } from 'vitest'
import { projectMathCoreItem, type MathCoreItem, type MathCoreTask } from '../../modules/math-learning-support/core-materials'
import { scoreMathCore, type MathCoreTrial } from '../../modules/math-learning-support/core-scoring'

const item = (id: string, practice = false): MathCoreItem => ({
  item_id: id, prompt: '数一数。', read_aloud: '请数一数。',
  options: [{ key: 'A', text: '2' }, { key: 'B', text: '3' }, { key: 'C', text: '4' }],
  answer_key: 'B', rationale: '有三个。', facet: '数量', practice, required_exposure: ['已学数数'],
})
const fixture: MathCoreTask = {
  task_id: 'synthetic', test_type: 'ml_number_relations', band: 'K', form: 'A',
  engine_version: '1.0.0', config_version: 'math-support-k-a-1.0.0', scoring_version: '1.0.0',
  report_version: '1.0.0', presentation_version: '1.0.0', publication_status: 'DRAFT', scientific_status: 'PILOT',
  budget_minutes: 8, formal_item_count: 8, practice_item_count: 2, required_exposure: ['已学数数'],
  items: Array.from({ length: 8 }, (_, index) => item('formal-' + index)),
  practice: [item('practice-1', true), item('practice-2', true)],
}
const trials = fixture.items.slice(0, 6).map((row, index): MathCoreTrial => ({
  itemId: row.item_id, outcome: 'ANSWERED', choice: index === 0 ? 'A' : 'B', elapsedMs: index * 1000,
}))
it('keeps wrong, unpresented, skipped and not taught evidence distinct', () => {
  const result = scoreMathCore(fixture, [...trials,
    { itemId: 'formal-6', outcome: 'SKIPPED', choice: null, elapsedMs: null },
    { itemId: 'formal-7', outcome: 'NOT_TAUGHT', choice: null, elapsedMs: null },
  ])
  expect(result).toMatchObject({ valid: 6, correct: 5, planned: 8, presented: 7, eligible: 7,
    notTaught: 1, skipped: 1, accuracy: 5 / 6, medianCorrectMs: 3000, quality: 'limited' })
  expect(result.facts.map(row => row.correct)).toEqual([false, true, true, true, true, true, null, null])
  expect(scoreMathCore(fixture, trials.slice(0, 5))).toMatchObject({ accuracy: null, quality: 'unavailable' })
  expect(scoreMathCore(fixture, trials.slice(0, 3)).facets[0].accuracy).toBeNull()
})
it('rejects practice rows and duplicated evidence and projects only the current item fields', () => {
  expect(() => scoreMathCore(fixture, [{ ...trials[0], itemId: 'practice-1' }])).toThrow('REFERENCE_MISMATCH')
  expect(() => scoreMathCore(fixture, [trials[0], trials[0]])).toThrow('REFERENCE_MISMATCH')
  expect(projectMathCoreItem(fixture.items[0], false)).toEqual({
    itemId: 'formal-0', prompt: '数一数。', choices: fixture.items[0].options,
  })
  expect(projectMathCoreItem(fixture.items[0], true)).toHaveProperty('readAloud', '请数一数。')
})


it('allows practice despite an incorrect answer, protects formal keys and persists interruptions separately', () => {
  const hash = 'a'.repeat(64)
  let state: MathCoreState | undefined
  let now = 1
  const step = (action: Parameters<typeof advanceMathCore>[2], increment = 100) => {
    now += increment
    const next = advanceMathCore(fixture, hash, action, state, now, false)
    state = next.state
    return next.view
  }
  const commit = (command: Record<string, unknown>) => step({ type: 'commit', command })
  expect(step({ type: 'start' })).toMatchObject({ step: 'instructions' })
  expect(commit({ kind: 'practice' })).toMatchObject({ practice: true, index: 1 })
  expect(commit({ kind: 'answer', itemId: 'practice-1', choice: 'A' })).toMatchObject({
    feedback: { choice: 'A', answer: 'B' },
  })
  expect(commit({ kind: 'next' })).toMatchObject({ practice: true, index: 2 })
  commit({ kind: 'answer', itemId: 'practice-2', choice: 'A' })
  expect(commit({ kind: 'next' })).toMatchObject({ step: 'practiceReview' })
  const first = commit({ kind: 'beginFormal' })
  expect(first).toMatchObject({ practice: false, index: 1, item: { itemId: 'formal-0' } })
  expect(first).not.toHaveProperty('feedback')
  expect(() => commit({ kind: 'answer', itemId: 'formal-1', choice: 'B' })).toThrow('PROTOCOL_DEVIATION')
  expect(commit({ kind: 'skip', itemId: 'formal-0' })).toMatchObject({ index: 2 })
  expect(step({ type: 'refresh' }, 301_000)).toMatchObject({ step: 'paused' })
  expect(commit({ kind: 'resume' })).toMatchObject({ index: 2, item: { itemId: 'formal-1' } })
  expect(commit({ kind: 'stop' })).toBeNull()
  expect(state!.trials.map(row => [row.itemId, row.outcome])).toEqual([
    ['formal-0', 'SKIPPED'], ['formal-1', 'INTERRUPTED'],
  ])
})
