import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import goldenCases from './fixtures/devkit-v1-golden-cases.json'
import { confidenceLevels, loadPrivateLearningMaterials, projectLearningStimulus } from '../../modules/student-development/learning/materials'
import { freezeArithmeticPlan, freezeJudgmentPlan, freezeRestudyPlan } from '../../modules/student-development/learning/protocol'
import { commitArithmeticStep, initializeArithmeticSteps, presentArithmeticStep } from '../../modules/student-development/learning/arithmetic-steps'
import { commitJudgmentStep, initializeJudgmentSteps, presentJudgmentStep } from '../../modules/student-development/learning/judgment-steps'
import { scoreChallengeChoice, scoreLearningJudgment, scoreReengagement, scoreRestudyAllocation } from '../../modules/student-development/learning/scoring'

import { bank, scope, response, calibrate } from './fixtures/learning-synthetic'

describe('frozen learning experiment plans and scorer', () => {
  it('chooses exact named stages and exposes only fields appropriate to the learning phase', () => {
    const plan = freezeJudgmentPlan(bank, { ...scope, task: 'M03' })
    expect(plan.groups.map(group => group.length)).toEqual([6, 6, 6, 6])
    expect(new Set(plan.testOrder)).toEqual(new Set(plan.groups.flat()))
    expect(plan.testOrder.length).toBe(24)
    expect(plan.planHash).toBe(freezeJudgmentPlan(bank, { ...scope, task: 'M03' }).planHash)
    expect(plan.groups.flat().every(id => !plan.practice.includes(id))).toBe(true)
    const item = bank.M03[5]
    const study = projectLearningStimulus(item, 'study')
    const judgment = projectLearningStimulus(item, 'judgment')
    const test = projectLearningStimulus(item, 'recognition')
    expect(study).toEqual({ id: item.id, cue: item.stimulus.cue, word: item.stimulus.studyTarget, durationMs: 4000 })
    expect(judgment).toEqual({ id: item.id, cue: item.stimulus.cue, confidenceLevels: [0, 25, 50, 75, 100] })
    expect(test).toEqual({ id: item.id, cue: item.stimulus.cue, timeoutMs: 20000, options: item.options })
    for (const projection of [study, judgment, test]) expect(projection).not.toHaveProperty('key')
  })

  it('balances the M01 reward and side, then records 6/12 choices independently from actual performance', () => {
    const plan = freezeArithmeticPlan(bank, { ...scope, task: 'M01' })
    const calibration = calibrate(plan, [8, 5, 4])
    for (const rewardRatio of [1, 2, 3]) {
      expect(plan.offers.filter(offer => offer.rewardRatio === rewardRatio).map(offer => offer.hardSide).sort())
        .toEqual(['left', 'left', 'right', 'right'])
    }
    const blocks = plan.offers.map((_, i) => {
      const hard = i % 2 === 0
      const keys = plan.plans[hard ? 1 : 0].formal
      const index = i - i % 2
      return { choice: hard ? 'hard' as const : 'easy' as const, responses: [response(keys[index]), response(keys[index + 1])] }
    })
    expect(scoreChallengeChoice(bank, plan, { calibration, blocks })).toMatchObject({
      comparisonDifficulty: 2, validChoices: 12, hardChoices: 6, hardChoiceRate: 0.5,
      easyExecution: { valid: 12, rate: 1 }, hardExecution: { valid: 12, rate: 1 },
    })
    expect(scoreChallengeChoice(bank, plan, { calibration: calibrate(plan, [8, 8, 8]), blocks: [] }))
      .toMatchObject({ applicability: 'NO_CALIBRATED_CONTRAST', hardChoiceRate: null })
    expect(() => scoreChallengeChoice(bank, plan, { calibration: calibrate(plan, [8, 8, 8]), blocks }))
      .toThrow('PROTOCOL_DEVIATION')
  })

  it('counts only real errors for M02 and leaves missing opportunity separate from stopping', () => {
    const plan = freezeArithmeticPlan(bank, { ...scope, task: 'M02' })
    const calibration = calibrate(plan, [8, 4, 2])
    const keys = plan.plans[1].formal
    const correct = { initial: response(keys[0]), choice: null, followup: null }
    expect(scoreReengagement(bank, plan, { calibration, blocks: [correct] })).toMatchObject({
      comparisonDifficulty: 2, errors: 0, validErrorChoices: 0, reengageRate: null,
    })
    expect(() => scoreReengagement(bank, plan, { calibration, blocks: [{ ...correct, choice: 'retry' }] }))
      .toThrow('PROTOCOL_DEVIATION')
    expect(scoreReengagement(bank, plan, { calibration, blocks: [
      { initial: response(keys[0], false), choice: 'retry', followup: response(keys[0]) },
      { initial: response(keys[1], false), choice: 'hint', followup: response(keys[1]) },
      { initial: response(keys[2], false), choice: 'switch', followup: response(keys[3]) },
      { initial: response(keys[4], false), choice: 'end', followup: null },
    ] })).toMatchObject({ errors: 4, validErrorChoices: 4, reengageRate: 0.75, retrySuccess: null })
    expect(scoreReengagement(bank, plan, { calibration, blocks: [
      { initial: { ...response(keys[0], false), interrupted: true }, choice: null, followup: null },
    ] })).toMatchObject({ errors: 0, reengageRate: null })
  })

  it('scores M03 paired time ordering, full accuracy and unavailable comparisons', () => {
    const plan = freezeJudgmentPlan(bank, { ...scope, task: 'M03' })
    const judgments = plan.groups.flat().map(itemId => ({ itemId, level: 100 as const }))
    const recognition = plan.testOrder.map(itemId => response(itemId))
    const base = { probabilityUnderstood: true, studyInterrupted: false, judgments, recognition }
    expect(scoreLearningJudgment(bank, plan, base)).toMatchObject({
      recognition: { correct: 24, valid: 24, rate: 1 }, pairs: 24, calibrationBiasPP: 0, brier: 0, auc: null,
    })
    expect(scoreLearningJudgment(bank, plan, { ...base, studyInterrupted: true }))
      .toMatchObject({ recognition: { rate: 1 }, pairs: 0, brier: null })
    const wrong = new Set(plan.testOrder.slice(0, 6))
    const separated = scoreLearningJudgment(bank, plan, {
      ...base,
      judgments: judgments.map(row => ({ ...row, level: wrong.has(row.itemId) ? 0 : 100 })),
      recognition: plan.testOrder.map(itemId => response(itemId, !wrong.has(itemId))),
    })
    expect(separated).toMatchObject({ pairs: 24, calibrationBiasPP: 0, brier: 0, auc: 1 })
    expect(() => scoreLearningJudgment(bank, plan, { ...base, recognition: [...recognition].reverse() }))
      .toThrow('PROTOCOL_DEVIATION')
  })

  it('freezes M04 independent order and assignment, checking paired and zero-opportunity results', () => {
    const plan = freezeRestudyPlan(bank, { ...scope, task: 'M04' })
    const variations = Array.from({ length: 40 }, (_, i) =>
      freezeRestudyPlan(bank, { ...scope, task: 'M04', seed: 'test-seed-' + i }))
    expect(new Set(variations.map(value => value.groups[0].groupId + value.groups[0].condition)).size).toBe(4)
    expect(new Set(plan.groups.flatMap(group => group.items)).size).toBe(24)
    expect(plan.groups.every(group => group.items.length === 12)).toBe(true)
    expect(plan.planHash).toBe(freezeRestudyPlan(bank, { ...scope, task: 'M04' }).planHash)

    const attempts = plan.groups.map(group => ({
      groupId: group.groupId,
      pre: group.items.map(id => response(id)),
      restudied: group.assignedRestudy ?? group.items.slice(0, 6),
      post: group.items.map(id => response(id)),
    }))
    const noWeak = scoreRestudyAllocation(bank, plan, attempts)
    expect(noWeak.gainDifferencePP).toBe(0)
    expect(noWeak.groups.find(group => group.condition === 'selected')).toMatchObject({
      pairedValid: 12, gainPP: 0, availableWeakCount: 0, selectedWeakRate: 0, selectedWeakCoverage: null,
    })

    const example = scoreRestudyAllocation(bank, plan, plan.groups.map(group => {
      const isSelected = group.condition === 'selected'
      return {
        groupId: group.groupId,
        pre: group.items.map((id, i) => i < 10 ? response(id, i < (isSelected ? 5 : 6)) : { itemId: id, option: null }),
        restudied: group.assignedRestudy ?? [0, 5, 6, 7, 8, 9].map(i => group.items[i]),
        post: group.items.map((id, i) => i < 10 ? response(id, i < 8) : { itemId: id, option: null }),
      }
    }))
    expect(example.groups.find(group => group.condition === 'selected')).toMatchObject({
      preAccuracy: 0.5, postAccuracy: 0.8, gainPP: 30, availableWeakCount: 5,
      selectedWeakRate: 5 / 6, selectedWeakCoverage: 1,
    })
    expect(example.groups.find(group => group.condition === 'assigned')).toMatchObject({ gainPP: 20 })
    expect(example.gainDifferencePP).toBe(10)
    const interrupted = scoreRestudyAllocation(bank, plan, [{ ...attempts[0], interrupted: true }])
    expect(interrupted.groups.map(group => group.gainPP)).toEqual([null, null])
    const wrongAssignedOrder = attempts.map((group, i) =>
      plan.groups[i].condition === 'assigned' ? { ...group, restudied: [...group.restudied].reverse() } : group)
    expect(() => scoreRestudyAllocation(bank, plan, wrongAssignedOrder)).toThrow('PROTOCOL_DEVIATION')
  })
})

type Expected = Record<string, number | null>
const privatePath = process.env.STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH
const bands = ['G46', 'G79', 'G1012'] as const
const forms = ['A', 'B'] as const

function frozenCase(id: string) {
  const entry = goldenCases.cases.find(c => c.id === id)
  if (!entry) throw new Error('Missing frozen fixture ' + id)
  return entry as { args: unknown[]; expected: unknown }
}

function assertMetric(actual: number | null, expected: number | null) {
  if (expected === null) expect(actual).toBeNull()
  else expect(actual).toBeCloseTo(expected, 10)
}

describe('reference scoring parity', () => {
  it('keeps the supplied synthetic fixture byte-identical', () => {
    const bytes = readFileSync(new URL('./fixtures/devkit-v1-golden-cases.json', import.meta.url))
    expect(createHash('sha256').update(bytes).digest('hex'))
      .toBe('a00e0087e2f386ab83c929e770df7a4546677d5022e4af74e1059ba2e96ffb2a')
  })

  it('fails closed when the referenced source is missing or contains different bytes', () => {
    expect(() => loadPrivateLearningMaterials('')).toThrow('MATERIAL_UNAVAILABLE')
    const bytesFromAnotherFile = new URL('./fixtures/devkit-v1-golden-cases.json', import.meta.url)
    expect(() => loadPrivateLearningMaterials(decodeURIComponent(bytesFromAnotherFile.pathname))).toThrow('REFERENCE_MISMATCH')
  })

  it.each(privatePath ? ['synthetic case','private bank'] : ['synthetic case'])('checks the frozen fixture on %s', mode => {
    const materials = mode === 'private bank' ? loadPrivateLearningMaterials(privatePath!) : bank
    const byId = new Map(Object.values(materials).flat().map(item => [item.id, item]))
    const answer = (itemId: string, value: number | null) => {
      const item = byId.get(itemId)
      if (!item) throw new Error('Frozen plan did not bind an exact item')
      const option = value === null ? null : value === 1 ? item.key : item.options.find(option => option.id !== item.key)!.id
      return { itemId, option }
    }
    for (const band of mode === 'private bank' ? bands : [scope.band]) for (const form of mode === 'private bank' ? forms : [scope.form]) {
      const s = { ...scope, band, form }
      const m01 = freezeArithmeticPlan(materials, { ...s, task: 'M01' })
      const m02 = freezeArithmeticPlan(materials, { ...s, task: 'M02' })
      const m03 = freezeJudgmentPlan(materials, { ...s, task: 'M03' })
      const m04 = freezeRestudyPlan(materials, { ...s, task: 'M04' })

      const m01Calibrate = (matrix: number[][]) =>
        m01.calibration.map((id, i) => answer(id, matrix[i % 3][Math.floor(i / 3)]))
      for (const key of ['calib_ceiling', 'calib_hard']) {
        const fixture = frozenCase(key)
        const result = scoreChallengeChoice(materials, m01, { calibration: m01Calibrate(fixture.args as number[][]), blocks: [] })
        const expected = fixture.expected as { rates: number[]; hardLevel: number | null }
        expect(result.calibration.map(row => row.rate)).toEqual(expected.rates)
        expect(result.comparisonDifficulty).toBe(expected.hardLevel)
      }
      const m01Balance = frozenCase('m01_balanced')
      const balance = m01Balance.args[0] as [number, number][]
      const perRatio = [0, 0, 0, 0]
      const frames = m01.offers.map(offer => {
        const expected = balance.filter(([ratio]) => ratio === offer.rewardRatio)[perRatio[offer.rewardRatio]++]
        return { choice: expected[1] ? 'hard' as const : 'easy' as const, responses: [1, 1] }
      })
      const m01Cursor = { easy: 0, hard: 0 }
      const m01Result = scoreChallengeChoice(materials, m01, {
        calibration: m01Calibrate(frozenCase('calib_hard').args as number[][]),
        blocks: frames.map(frame => ({
          choice: frame.choice,
          responses: frame.responses.map(y => answer(m01.plans[frame.choice === 'hard' ? 2 : 0].formal[m01Cursor[frame.choice]++], y)),
        })),
      })
      const balanceExpected = m01Balance.expected as { overall: Expected; byReward: Record<string, Expected> }
      expect([m01Result.hardChoices, m01Result.validChoices, m01Result.hardChoiceRate])
        .toEqual([balanceExpected.overall.numerator, balanceExpected.overall.denominator, balanceExpected.overall.value])
      for (const row of m01Result.byReward) {
        const expected = balanceExpected.byReward[row.rewardRatio]
        expect([row.hardChoices, row.validChoices, row.hardChoiceRate]).toEqual([expected.numerator, expected.denominator, expected.value])
      }

      for (const key of ['m02_no_error', 'm02_choice']) {
        const fixture = frozenCase(key)
        const initial = fixture.args[0] as number[]
        const choices = fixture.args[1] as (null | 'retry' | 'hint' | 'switch' | 'stop')[]
        let next = 0
        const result = scoreReengagement(materials, m02, {
          calibration: m02.calibration.map((id, index) => answer(id, Number(Math.floor(index / 3) < [8, 4, 2][index % 3]))),
          blocks: initial.map((y, index) => {
            const id = m02.plans[1].formal[next++]
            const choice = choices[index]
            const followup = choice && choice !== 'stop'
              ? answer(choice === 'switch' ? m02.plans[1].formal[next++] : id, 1) : null
            return { initial: answer(id, y), choice: choice === 'stop' ? 'end' : choice, followup }
          }),
        })
        const expected = fixture.expected as { wrongN: number; choices: Expected; reengageRate: number | null }
        const { retry, hint, switch: swap, end, noChoice } = result.distribution
        expect({ retry, hint, switch: swap, stop: end, missing: noChoice }).toEqual(expected.choices)
        expect(result.errors).toBe(expected.wrongN)
        assertMetric(result.reengageRate, expected.reengageRate)
      }

      for (const key of ['m03_perfect', 'm03_example', 'm03_auc']) {
        const fixture = frozenCase(key)
        const [p, y] = fixture.args as number[][]
        const judgments = new Map(m03.testOrder.map((id, index) => [id, confidenceLevels.find(level => level / 100 === p[index]) ?? null]))
        const result = scoreLearningJudgment(materials, m03, {
          probabilityUnderstood: true,
          studyInterrupted: false,
          judgments: m03.groups.flatMap(group => group.map(itemId => ({ itemId, level: judgments.get(itemId)! }))),
          recognition: m03.testOrder.slice(0, y.length).map((id, index) => answer(id, y[index])),
        })
        const expected = fixture.expected as Expected
        expect(result.pairs).toBe(expected.pairs)
        assertMetric(result.recognition.rate, expected.accuracy)
        assertMetric(result.calibrationBiasPP, expected.biasPP)
        assertMetric(result.brier, expected.brier)
        assertMetric(result.auc, expected.auc)
      }

      for (const key of ['m04_example', 'm04_no_weak']) {
        const fixture = frozenCase(key)
        const [selectedPre, selectedPost, selection, assignedPre, assignedPost] = fixture.args as (number | null)[][]
        const result = scoreRestudyAllocation(materials, m04, m04.groups.map(group => {
          const isSelected = group.condition === 'selected'
          return {
            groupId: group.groupId,
            pre: group.items.map((id, i) => answer(id, (isSelected ? selectedPre : assignedPre)[i])),
            restudied: group.assignedRestudy ?? selection.map(i => group.items[i!]),
            post: group.items.map((id, i) => answer(id, (isSelected ? selectedPost : assignedPost)[i])),
          }
        }))
        const selected = result.groups.find(group => group.condition === 'selected')!
        const assigned = result.groups.find(group => group.condition === 'assigned')!
        const expected = fixture.expected as Expected
        assertMetric(selected.gainPP, expected.selectedGainPP)
        assertMetric(assigned.gainPP, expected.assignedGainPP)
        assertMetric(result.gainDifferencePP, expected.differencePP)
        assertMetric(selected.selectedWeakRate, expected.selectedWeakRate)
        assertMetric(selected.selectedWeakCoverage, expected.weakCoverage)
        expect(selected.availableWeakCount).toBe(expected.weakN)
      }
    }
  })
})

describe('arithmetic presentation and response locks', () => {
  function exercise(task: 'M01' | 'M02') {
    const plan = freezeArithmeticPlan(bank, { ...scope, task })
    let now = 0
    let current = initializeArithmeticSteps(plan, now)

    return {
      get state() { return current },
      get now() { return now },
      plan,
      show(elapsed = 0) {
        now += elapsed
        const next = presentArithmeticStep(bank, plan, current, current.revision, now)
        current = next.state
        return next.view
      },
      commit(action: unknown, elapsed = 0) {
        now += elapsed
        current = commitArithmeticStep(bank, plan, current, current.revision, action, now)
      },
    }
  }

  function finishArithmeticPractice(run: ReturnType<typeof exercise>, option = 'A') {
    for (let i = 0; i < 6; i++) {
      run.show()
      run.commit({ kind: 'answer', option })
      run.show()
      run.commit({ kind: 'next' })
    }
  }

  function beginArithmeticPractice(run: ReturnType<typeof exercise>) {
    for (let i = 0; i < 3; i++) {
      const demo = run.show()
      expect(demo.phase).toBe('demo')
      expect(demo).toHaveProperty('demonstrationOption', 'A')
      run.commit({ kind: 'next' })
    }
  }

  function finishArithmeticCalibration(run: ReturnType<typeof exercise>, correctByDifficulty: number[]) {
    for (let i = 0; i < 24; i++) {
      const projection = run.show()
      expect(projection.phase).toBe('calibration')
      expect(projection).not.toHaveProperty('demonstrationOption')
      run.commit({ kind: 'answer', option: Math.floor(i / 3) < correctByDifficulty[i % 3] ? 'A' : 'B' }, 400)
    }
  }

  it('does not reuse practice for formal arithmetic and gives one practice retry', () => {
    const run = exercise('M01')
    beginArithmeticPractice(run)
    finishArithmeticPractice(run, 'B')
    expect(run.state).toMatchObject({ phase: 'practice', practiceRound: 1 })
    finishArithmeticPractice(run, 'B')
    expect(run.state).toMatchObject({ phase: 'finished', endReason: 'PRACTICE_NOT_UNDERSTOOD', calibration: [] })
  })

  it('locks M01 choices and suspends any already shown uncommitted step after refresh', () => {
    const run = exercise('M01')
    beginArithmeticPractice(run)
    finishArithmeticPractice(run)
    finishArithmeticCalibration(run, [8, 5, 4])
    expect(run.show()).toMatchObject({ phase: 'chooseDifficulty', offers: expect.arrayContaining([
      { choice: 'easy', difficulty: 1, points: 1 },
      expect.objectContaining({ choice: 'hard', difficulty: 2 }),
    ]) })
    expect(() => commitArithmeticStep(bank, run.plan, run.state, run.state.revision - 1, {
      kind: 'chooseDifficulty', choice: 'easy',
    }, run.now)).toThrow('PROTOCOL_DEVIATION')
    run.commit({ kind: 'chooseDifficulty', choice: 'hard' })
    run.show()
    run.commit({ kind: 'answer', option: 'B' }, 300)
    expect(run.show()).toEqual({ phase: 'executionReview', outcome: 'incorrect', points: 0 })
    run.commit({ kind: 'next' })
    run.show()
    expect(() => run.show()).toThrow('RESTART_REQUIRED')
    run.commit({ kind: 'restartRequired' })
    expect(run.state).toMatchObject({ phase: 'finished', endReason: 'RESTART_REQUIRED' })
    expect(run.state.choices).toHaveLength(1)
    expect(run.state.choices[0]).toMatchObject({ choice: 'hard', responses: [{ option: 'B' }] })
    expect(() => run.show()).toThrow('PROTOCOL_DEVIATION')
  })

  it('opens M02 choices only for a real error and shows a hint only after that choice', () => {
    const run = exercise('M02')
    beginArithmeticPractice(run)
    finishArithmeticPractice(run)
    finishArithmeticCalibration(run, [8, 4, 2])

    expect(run.show()).toMatchObject({ phase: 'initial', hint: null })
    run.commit({ kind: 'answer', option: 'B' }, 20000)
    expect(run.show()).toMatchObject({ phase: 'afterInitial', feedback: null, choices: ['next', 'end'] })
    expect(() => run.commit({ kind: 'chooseResponse', choice: 'hint' })).toThrow('PROTOCOL_DEVIATION')
    run.commit({ kind: 'next' })

    expect(run.show()).toMatchObject({ phase: 'initial', hint: null })
    run.commit({ kind: 'answer', option: 'B' }, 200)
    expect(run.show()).toMatchObject({
      phase: 'afterInitial', feedback: '这次答案没有匹配。你可以选下一步。', choices: ['retry', 'hint', 'switch', 'end'],
    })
    run.commit({ kind: 'chooseResponse', choice: 'hint' })
    expect(run.show()).toMatchObject({ phase: 'followup', hint: '先乘后加' })
    run.commit({ kind: 'answer', option: 'A' }, 300)
    expect(scoreReengagement(bank, run.plan, { calibration: run.state.calibration, blocks: run.state.attempts }))
      .toMatchObject({ errors: 1, distribution: { hint: 1, noChoice: 0 }, reengageRate: null })
  })
})

describe('M03 stage separation and timing', () => {
  it('requires practice and the timed study and judgment phases before revealing any test options', () => {
    const plan = freezeJudgmentPlan(bank, { ...scope, task: 'M03' })
    let now = 0
    let state = initializeJudgmentSteps(plan, now)
    const present = () => {
      const observation = presentJudgmentStep(bank, plan, state, state.revision, now)
      state = observation.state
      return observation.view
    }
    const commit = (action: unknown, elapsed = 0, confirmed = false) => {
      now += elapsed
      state = commitJudgmentStep(bank, plan, state, state.revision, action, now, confirmed)
    }
    expect(() => commit({ kind: 'recognize', option: 'A' })).toThrow('PROTOCOL_DEVIATION')
    for (let group = 0; group < 2; group++) {
      for (let i = 0; i < 2; i++) {
        const study = present()
        expect(study).toMatchObject({ phase: 'study', practice: true, stimulus: { durationMs: 4000 } })
        expect(study).not.toHaveProperty('stimulus.options')
        expect(() => commit({ kind: 'next' }, 3999)).toThrow('PROTOCOL_DEVIATION')
        commit({ kind: 'next' }, 1)
      }
      for (let i = 0; i < 2; i++) {
        expect(present()).toMatchObject({ phase: 'judgment', practice: true })
        commit({ kind: 'judge', level: 75 })
      }
      for (let i = 0; i < 2; i++) {
        expect(present()).toMatchObject({ phase: 'recognition', practice: true })
        commit({ kind: 'recognize', option: 'B' })
      }
    }
    expect(present()).toMatchObject({ phase: 'practiceReview', completedPracticeItems: 4 })
    commit({ kind: 'next' }, 0, true)
    expect(state.probabilityUnderstood).toBe(true)

    for (let group = 0; group < 4; group++) {
      for (let i = 0; i < 6; i++) {
        expect(present()).toMatchObject({ phase: 'study', practice: false })
        if (group === 0 && i === 0) commit({ kind: 'focusLoss' }, 10)
        else commit({ kind: 'next' }, 4000)
      }
      expect(present()).toMatchObject({ phase: 'rest', durationMs: 10000 })
      expect(() => commit({ kind: 'next' }, 9999)).toThrow('PROTOCOL_DEVIATION')
      commit({ kind: 'next' }, 1)
      for (let i = 0; i < 6; i++) {
        const judgment = present()
        expect(judgment).toMatchObject({ phase: 'judgment', practice: false,
          stimulus: { id: plan.groups[group][i], confidenceLevels: [0, 25, 50, 75, 100] } })
        expect(judgment).not.toHaveProperty('stimulus.options')
        expect(judgment).not.toHaveProperty('stimulus.word')
        commit({ kind: 'judge', level: 100 })
      }
    }
    for (const itemId of plan.testOrder) {
      const test = present()
      expect(test).toMatchObject({ phase: 'recognition', practice: false, stimulus: { id: itemId } })
      expect(test).not.toHaveProperty('stimulus.word')
      expect(test).not.toHaveProperty('stimulus.key')
      commit({ kind: 'recognize', option: 'A' }, 100)
    }
    expect(state).toMatchObject({ phase: 'finished', endReason: 'COMPLETED', studyInterrupted: true })
    expect(scoreLearningJudgment(bank, plan, state))
      .toMatchObject({ recognition: { rate: 1 }, pairs: 0, brier: null, auc: null })
  })
})
