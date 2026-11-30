import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { normalizeVoxels, rotatedVoxels } from '../../modules/student-development/reasoning/material-audit'
import { loadPrivateReasoningMaterials, projectReasoningItem } from '../../modules/student-development/reasoning/materials'
import { freezeReasoningPlan } from '../../modules/student-development/reasoning/protocol'
import { selectStudentDevelopmentPlan } from '../../modules/student-development/plans'
import { frozenReasoningVisits } from '../../modules/student-development/reasoning/schedule'
import { scoreReasoning } from '../../modules/student-development/reasoning/scoring'

const privateBank = process.env.STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH
const scope = { caseBinding: 'f'.repeat(64), band: 'G46', form: 'A', seed: 'synthetic-reasoning-assignment' } as const

describe('S3 frozen core reasoning', () => {
  it('rotates in both right-hand directions and preserves the identical shape after translation only', () => {
    const shape: [number, number, number][] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 1, 1]]
    const rotated = rotatedVoxels(shape, 'Z', 1)
    expect(rotated).toEqual([[0, 0, 0], [0, 0, 1], [1, 0, 0], [1, 1, 0]])
    expect(rotatedVoxels(rotated, 'Z', 3)).toEqual(normalizeVoxels(shape))
    expect(rotatedVoxels(shape, 'Y', 1)).not.toEqual(rotated)
  })

  it('freezes the school proctor visit boundaries and exact slot time budgets', () => {
    const selection = { version: '1.0.0', band: 'G46', subject: 'general', role: 'student' } as const
    const schedule = (planKey: string) => frozenReasoningVisits(planKey, selectStudentDevelopmentPlan({ ...selection, planKey }).slots)
    expect(schedule('G_A')).toEqual([
      { visit: 1, slotKeys: ['slot_1', 'slot_2', 'slot_3'], plannedSec: 1620, ceilingSec: 1800 },
      { visit: 2, slotKeys: ['slot_4', 'slot_5', 'slot_6'], plannedSec: 1140, ceilingSec: 1800 },
    ])
    expect(schedule('G_B')?.map(row => row.plannedSec)).toEqual([1620, 1440, 1440])
  })

  it.runIf(Boolean(privateBank))('matches the four supplied rate goldens using confirmed canonical choices', () => {
    const bank = loadPrivateReasoningMaterials(privateBank!)
    const goldens = JSON.parse(readFileSync(join(dirname(privateBank!), 'golden_cases.json'), 'utf8')) as {
      cases: { id: string; scorer: string; args: [(0 | 1 | null)[], number]; expected: {
        numerator: number; denominator: number; value: number | null
      } }[]
    }
    const cases = goldens.cases.filter(row => row.scorer === 'rate')
    expect(cases.map(row => row.id)).toEqual(['rate_12', 'all_wrong', 'too_few', 'empty'])
    for (const task of ['G01', 'G02', 'G03'] as const) {
      const plan = freezeReasoningPlan(bank, { ...scope, task }, 'G_A')
      for (const { args: [pattern, minimum], expected } of cases) {
        expect(minimum).toBe(10)
        const observations = plan.formal.map(({ id }, i) => {
          const row = bank[task].find(item => item.id === id)!
          if (pattern[i] === null) return { itemId: id, choice: null, omission: 'SKIPPED' as const }
          return { itemId: id, choice: pattern[i] ? row.key : row.options.find(option => option.id !== row.key)!.id }
        })
        expect(scoreReasoning(bank, plan, observations).total).toMatchObject({
          correct: expected.numerator, valid: expected.denominator, accuracy: expected.value,
        })
      }
    }
  })

  it.runIf(Boolean(privateBank))('binds the unchanged materials and partitions all grade, form and task scopes', () => {
    const bank = loadPrivateReasoningMaterials(privateBank!)
    expect(Object.values(bank).reduce((total, rows) => total + rows.length, 0)).toBe(720)
    for (const task of ['G01', 'G02', 'G03'] as const) {
      const keyed = new Map(bank[task].map(item => [item.id, item]))
      for (const band of ['G46', 'G79', 'G1012'] as const) {
        for (const form of ['A', 'B'] as const) {
          const bound = { ...scope, task, band, form }
          const screen = freezeReasoningPlan(bank, bound, 'G_A')
          const deep = freezeReasoningPlan(bank, { ...bound, seed: 'deep-seed' }, 'G_B', screen)
          expect(screen.formal.map(row => row.difficulty)).toEqual(Array.from({ length: 4 }, () => [1, 2, 3]).flat())
          expect(deep.formal.map(row => row.difficulty)).toEqual(Array.from({ length: 8 }, () => [1, 2, 3]).flat())
          expect(deep.priorPlanHash).toBe(screen.planHash)
          expect(new Set([...screen.formal, ...deep.formal].map(row => row.id)).size).toBe(36)
          expect([...screen.formal, ...deep.formal].every(row => {
            const item = keyed.get(row.id)!
            return item.band === band && item.form === form && item.stage === 'FORMAL'
          })).toBe(true)
          expect(screen.practice).toHaveLength(4)
          expect(deep.practice.every(id => !deep.formal.some(row => row.id === id))).toBe(true)
          expect(screen.planHash).toBe(freezeReasoningPlan(bank, bound, 'G_A').planHash)
          expect(() => freezeReasoningPlan(bank, bound, 'G_B')).toThrow('REFERENCE_MISMATCH')
          expect(() => freezeReasoningPlan(bank, { ...bound, form: form === 'A' ? 'B' : 'A' }, 'G_B', screen)).toThrow('REFERENCE_MISMATCH')
          const altered = { ...screen, formal: screen.formal.slice(0, 2) }
          expect(() => freezeReasoningPlan(bank, bound, 'G_B', altered)).toThrow('REFERENCE_MISMATCH')
          const fullFirst = freezeReasoningPlan(bank, bound, 'FULL_FIRST')
          const fullSecond = freezeReasoningPlan(bank, bound, 'FULL_SECOND', fullFirst)
          expect(new Set([...fullFirst.formal, ...fullSecond.formal].map(row => row.id)).size).toBe(36)
          expect(() => freezeReasoningPlan(bank, bound, 'G_B', fullFirst)).toThrow('REFERENCE_MISMATCH')

          const allCorrect = screen.formal.map(({ id }) => ({ itemId: id, choice: keyed.get(id)!.key }))
          expect(scoreReasoning(bank, screen, allCorrect)).toMatchObject({
            total: { planned: 12, presented: 12, valid: 12, correct: 12, accuracy: 1 },
            ceilingNote: '本题本不能进一步区分更高表现',
          })
          expect(scoreReasoning(bank, screen, allCorrect.slice(0, 2))).toMatchObject({
            total: { planned: 12, presented: 2, valid: 2, correct: 2, accuracy: null }, ceilingNote: null,
          })
          const missing = screen.formal.map(({ id }) => ({ itemId: id, choice: null, omission: 'SKIPPED' as const }))
          expect(scoreReasoning(bank, screen, missing)).toMatchObject({
            total: { planned: 12, presented: 12, answered: 0, valid: 0, correct: 0, accuracy: null },
          })
          expect(() => scoreReasoning(bank, screen, allCorrect.slice().reverse())).toThrow('PROTOCOL_DEVIATION')
          expect(() => scoreReasoning(bank, screen, [{ itemId: screen.practice[0], choice: 'A' }])).toThrow('PROTOCOL_DEVIATION')
          const projection = projectReasoningItem(keyed.get(screen.formal[0].id)!)
          expect(projection.options).toHaveLength(4)
          expect(JSON.stringify(projection)).not.toMatch(/"key"|"ruleCoefficients"|"encoding"/)
        }
      }
    }
  })
})
