import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { advanceDynamicSteps, type DynamicState } from '../../modules/student-development/specialty/dynamic-steps'
import { specialtyConfig } from '../../modules/student-development/specialty/identity'
import { loadSpecialtyBank } from '../../modules/student-development/specialty/materials'
import {
  dynamicStageItemIds, freezeDynamicPlan, freezeSciencePlan, validateDelayWindow,
} from '../../modules/student-development/specialty/objective-plans'
import { scoreDynamic, scoreScience, type GuidedObservation, type ObjectiveObservation } from '../../modules/student-development/specialty/objective-scoring'
import { freezeWorkPlan } from '../../modules/student-development/specialty/work-plans'
import { resolveWorkReview, summarizeWorkEvidence } from '../../modules/student-development/specialty/work-scoring'

const privateBank = process.env.STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH
const scope = { band: 'G46', form: 'A' } as const
const dynamicConfig = specialtyConfig({ ...scope, task: 'G04', domain: 'S', visit: 'INITIAL' })
const caseBinding = 'd'.repeat(64)
const initialAt = Date.UTC(2026, 10, 10, 12)
const session = { seed: 's4-private-cases', caseBinding, admissionMs: initialAt }
const hour = 60 * 60 * 1000
const proof = {
  completedAtMs: initialAt, caseBinding, band: scope.band, form: scope.form, domain: 'S' as const,
  initialPlanHash: 'a'.repeat(64), initialFinalHash: 'b'.repeat(64), nearAccuracy: 1,
}
type Bit = 0 | 1 | null

describe('S4 objective and independently reviewed measurements', () => {
  it('accepts the inclusive 20–36 hour delay-only window without rounding', () => {
    expect(() => validateDelayWindow(initialAt, initialAt + 20 * hour - 1)).toThrow('REFERENCE_MISMATCH')
    expect(() => validateDelayWindow(initialAt, initialAt + 20 * hour)).not.toThrow()
    expect(() => validateDelayWindow(initialAt, initialAt + 36 * hour)).not.toThrow()
    expect(() => validateDelayWindow(initialAt, initialAt + 36 * hour + 1)).toThrow('REFERENCE_MISMATCH')
  })

  it('keeps unresolved criteria pending and preserves already-agreed criteria', () => {
    const submission = { text: '合成作品，用于测试评分流程。' }
    const left = { point1: 1, point2: 1, point3: 0, point4: 1 }
    const right = { point1: 0, point2: 1, point3: 0, point4: 1 }
    expect(resolveWorkReview('FORMAL', submission, left, right))
      .toEqual({ disputed: ['point1'], resolved: null, status: 'PENDING_REVIEW' })
    const decision = resolveWorkReview('FORMAL', submission, left, right, { point1: 1, point2: 0, point3: 1, point4: 0 })
    expect(decision).toEqual({ disputed: ['point1'], status: 'REVIEWED', resolved: left })
    const reviewed = { stage: 'FORMAL', resolved: decision.resolved } as const
    expect(summarizeWorkEvidence([reviewed, reviewed, reviewed]).math).toMatchObject({ reviewed: 3, ratio: null })
    expect(summarizeWorkEvidence([reviewed, reviewed, reviewed, reviewed]).math)
      .toMatchObject({ reviewed: 4, maximum: 16, points: 12, ratio: 0.75 })
  })

  it('does not count a duplicate idea twice, and treats a valid zero as a result', () => {
    const submission = { ideas: ['一条合成文本', '另一条合成文本'] }
    const rating = { ideas: [
      { valid: true, duplicateOf: null, category: '组织标记', novelty: 0, categoryNote: null },
      { valid: false, duplicateOf: 0, category: null, novelty: null, categoryNote: null },
    ] }
    const result = resolveWorkReview('DIVERGE', submission, rating, rating)
    expect(result.status).toBe('REVIEWED')
    const reviewed = { stage: 'DIVERGE', resolved: result.resolved } as const
    expect(summarizeWorkEvidence([reviewed, reviewed]).diverge).toEqual({
      reviewed: 2, fluency: 1, flexibility: 1, novelty: 0, noveltyN: 2,
    })
    const invalid = { ideas: [{ ...rating.ideas[0], category: '其他' }, rating.ideas[1]] }
    expect(() => resolveWorkReview('DIVERGE', submission, invalid, rating)).toThrow('PROTOCOL_DEVIATION')
  })

  it.runIf(Boolean(privateBank))('validates exact scope and selection for all original S4 material', () => {
    const bank = loadSpecialtyBank(privateBank!)
    expect(Object.fromEntries(Object.entries(bank).map(([task, rows]) => [task, rows.length])))
      .toEqual({ G04: 360, G05: 36, G06: 216, G07: 54 })
    for (const band of ['G46', 'G79', 'G1012'] as const) {
      for (const form of ['A', 'B'] as const) {
        for (const domain of ['S', 'N'] as const) {
          const initial = freezeDynamicPlan(bank, specialtyConfig({ task: 'G04', band, form, domain, visit: 'INITIAL' }), session)
          const late = specialtyConfig({ task: 'G04', band, form, domain, visit: 'DELAY' })
          const earlier = { ...proof, band, form, domain, initialPlanHash: initial.planHash }
          const revisit = { ...session, admissionMs: initialAt + 24 * hour }
          const delayed = freezeDynamicPlan(bank, late, revisit, earlier)
          expect(initial.stages.map(stage => stage.ids.length)).toEqual([6, 2, 4, 6, 6])
          expect(delayed.stages.map(stage => stage.ids.length)).toEqual([6])
          expect(delayed.stages[0].ids.every(id => !initial.stages.some(stage => stage.ids.includes(id)))).toBe(true)
          expect(() => freezeDynamicPlan(bank, late, revisit, { ...earlier, caseBinding: 'e'.repeat(64) })).toThrow('REFERENCE_MISMATCH')
          expect(() => freezeDynamicPlan(bank, late, revisit)).toThrow('REFERENCE_MISMATCH')
        }
        for (const mode of ['standard', 'research'] as const) {
          const plan = freezeSciencePlan(bank, specialtyConfig({ task: 'G06', band, form, mode }), session.seed)
          const perDomain = mode === 'standard' ? 12 : 18
          expect(plan.items).toHaveLength(2 * perDomain)
          expect(new Set(plan.items.map(item => item.itemId)).size).toBe(2 * perDomain)
          expect(plan.items.every((row, i) => i === 0 || plan.items[i - 1].stage !== row.stage)).toBe(true)
          const correct = new Map(bank.G06.map(item => [item.id, item.key]))
          const observations = plan.items.map(({ itemId }): ObjectiveObservation => ({ itemId, choice: correct.get(itemId)!, elapsedMs: 100 }))
          expect(scoreScience(bank, plan, observations)).toMatchObject({ design: { accuracy: 1, planned: perDomain },
            evidence: { accuracy: 1, planned: perDomain } })
          expect(scoreScience(bank, plan, observations.slice(0, 2)).design.accuracy).toBeNull()
          expect(() => scoreScience(bank, plan, observations.slice().reverse())).toThrow('PROTOCOL_DEVIATION')
          expect(freezeWorkPlan(bank, specialtyConfig({ task: 'G07', band, form, mode }), session.seed).items)
            .toHaveLength(mode === 'standard' ? 6 : 9)
        }
        expect(freezeWorkPlan(bank, specialtyConfig({ task: 'G05', band, form, mode: 'standard' }), session.seed).items).toHaveLength(6)
      }
    }
  })

  it.runIf(Boolean(privateBank))('matches the original paired and missed visit goldens', () => {
    const bank = loadSpecialtyBank(privateBank!)
    const initial = freezeDynamicPlan(bank, dynamicConfig, session)
    const linked = specialtyConfig({ ...scope, task: 'G04', domain: 'S', visit: 'DELAY' })
    const cases = JSON.parse(readFileSync(join(dirname(privateBank!), 'golden_cases.json'), 'utf8')).cases as Array<{
      scorer: string; args: [Bit[], Bit[], Bit[], Bit[], (0 | 1 | 2 | 3 | null)[], boolean]; expected: Record<string, number | null>
    }>
    const recode = (ids: readonly string[], entries: Bit[]): ObjectiveObservation[] => ids.map((itemId, index) => {
      const item = bank.G04.find(row => row.id === itemId)!
      const result = entries[index]
      if (result === null) return { itemId, choice: null, omission: 'SKIPPED', elapsedMs: 100 }
      return { itemId, choice: result ? item.key : item.options.find(choice => choice.id !== item.key)!.id, elapsedMs: 100 }
    })
    for (const { args: [pre, near, far, delay, hints, paired], expected } of cases.filter(row => row.scorer === 'dynamic')) {
      const guided = dynamicStageItemIds(initial, 'GUIDED').flatMap((itemId, i): GuidedObservation[] =>
        hints[i] === null ? [] : [{ itemId, maxHint: hints[i]!, completed: true, attempts: [], elapsedMs: 100 }])
      const baseline = scoreDynamic(bank, initial, {
        PRE: recode(dynamicStageItemIds(initial, 'PRE'), pre), NEAR: recode(dynamicStageItemIds(initial, 'NEAR'), near),
        FAR: recode(dynamicStageItemIds(initial, 'FAR'), far), DELAY: [],
      }, guided)
      const delayed = paired ? freezeDynamicPlan(bank, linked, { ...session, admissionMs: initialAt + 24 * hour },
        { ...proof, nearAccuracy: baseline.stages.NEAR.accuracy }) : null
      const followUp = delayed && scoreDynamic(bank, delayed, {
        PRE: [], NEAR: [], FAR: [], DELAY: recode(dynamicStageItemIds(delayed, 'DELAY'), delay),
      }, [])
      const actual = { pre: baseline.stages.PRE.accuracy, near: baseline.stages.NEAR.accuracy,
        far: baseline.stages.FAR.accuracy, delay: followUp?.stages.DELAY.accuracy ?? null,
        nearMinusPrePP: baseline.nearMinusPrePP, delayMinusNearPP: followUp?.delayMinusNearPP ?? null,
        hintMean: baseline.hintMean }
      for (const [key, value] of Object.entries(actual)) {
        if (value === null) expect(expected[key], key).toBeNull()
        else expect(value, key).toBeCloseTo(expected[key]!, 12)
      }
    }
  })

  it.runIf(Boolean(privateBank))('keeps formal feedback private and requires the full demo reading time', () => {
    const bank = loadSpecialtyBank(privateBank!)
    const plan = freezeDynamicPlan(bank, dynamicConfig, session)
    let state: DynamicState | undefined
    let now = initialAt
    const commit = (kind: string) => {
      const step = advanceDynamicSteps(bank, plan, state, {
        type: 'commit', command: { kind },
      }, ++now)
      state = step.state
      return step
    }
    state = advanceDynamicSteps(bank, plan, state, { type: 'start' }, now).state
    commit('practiceDone')
    let step = commit('next')
    for (let i = 0; i < 6; i++) {
      expect(step.view).toMatchObject({ kind: 'dynamicObjective', stage: 'PRE' })
      expect(JSON.stringify(step.view)).not.toMatch(/"key"|"hints"|"solution"/)
      step = commit('skip')
    }
    expect(step.view).toMatchObject({ kind: 'dynamicControl', stage: 'DEMO' })
    expect(commit('next').view).toMatchObject({ kind: 'dynamicDemo', notBeforeMs: 10000 })
    expect(() => commit('next')).toThrow('PROTOCOL_DEVIATION')
    now += 10_000
    expect(commit('next').view).toMatchObject({ kind: 'dynamicDemo', index: 2 })
    now += 10_000
    expect(commit('next').view).toMatchObject({ kind: 'dynamicControl', stage: 'GUIDED' })
  })
})
