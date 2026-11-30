import { StudentDevelopmentProtocolError } from '../private-bank'
import type { ReasoningBank, ReasoningOptionId } from './materials'
import type { ReasoningPlan } from './protocol'

const fail = (): never => { throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION') }
type Observation = {
  itemId: string
  choice: ReasoningOptionId | null
  omission?: 'SKIPPED' | 'TIMEOUT' | 'FOCUS_LOSS' | 'INTERRUPTED'
}

export function scoreReasoning(bank: ReasoningBank, plan: ReasoningPlan, observed: readonly Observation[]) {
  if (observed.length > plan.formal.length) return fail()
  const byId = new Map(bank[plan.task].map(item => [item.id, item]))
  const levels = ([1, 2, 3] as const).map(difficulty => ({
    difficulty, planned: plan.formal.filter(row => row.difficulty === difficulty).length,
    presented: 0, answered: 0, valid: 0, correct: 0,
  }))
  observed.forEach(({ itemId, choice, omission }, index) => {
    const planned = plan.formal[index]
    const item = byId.get(itemId)
    if (planned.id !== itemId || !item || item.task !== plan.task || item.band !== plan.band || item.form !== plan.form
      || item.stage !== 'FORMAL' || item.difficulty !== planned.difficulty
      || (choice !== null && !item.options.some(option => option.id === choice))
      || (choice === null && !omission) || (choice !== null && (omission === 'SKIPPED' || omission === 'TIMEOUT'))) return fail()
    const row = levels[planned.difficulty - 1]
    row.presented++
    if (choice !== null) row.answered++
    if (choice === null || omission) return
    row.valid++
    if (choice === item.key) row.correct++
  })
  const total = levels.reduce((sum, row) => ({
    planned: sum.planned + row.planned, presented: sum.presented + row.presented,
    answered: sum.answered + row.answered, valid: sum.valid + row.valid, correct: sum.correct + row.correct,
  }), { planned: 0, presented: 0, answered: 0, valid: 0, correct: 0 })
  const screen = plan.formal.length === 12
  const minimumPerLevel = screen ? 3 : 6
  const rate = (correct: number, valid: number, minimum: number) => valid >= minimum ? correct / valid : null
  return {
    total: { ...total, accuracy: rate(total.correct, total.valid, screen ? 10 : 20) },
    byDifficulty: levels.map(row => ({ ...row, accuracy: rate(row.correct, row.valid, minimumPerLevel) })),
    ceilingNote: total.correct === total.planned
      ? '本题本不能进一步区分更高表现' : null,
  }
}
