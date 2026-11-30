import { describe, expect, it } from 'vitest'
import { listMathSupportProfiles } from '../../modules/math-learning-support/catalog'
import {
  loadMathSituationModule, normalizeMathSituationFinal, projectMathSituationQuestions,
} from '../../modules/math-learning-support/situation-materials'

describe.skipIf(!process.env.MATH_SUPPORT_PRIVATE_BANK_DIRECTORY)('original math situations bank', () => {
  it('binds 42 exact situations, with an answer-free presentation for each band', () => {
    const ids: string[] = []
    for (const profile of listMathSupportProfiles().filter(row => row.form === 'A')) {
      const bands = [
        loadMathSituationModule(profile.parent.optional![0], profile.band),
        loadMathSituationModule(profile.teacherClass.optional![0], profile.band),
      ]
      for (const module of bands) {
        const publicView = projectMathSituationQuestions(module)
        ids.push(...publicView.identity.scenarioIds)
        expect(publicView.scenes.length).toBe(module.identity.role === 'PARENT' ? 3 : 4)
        expect(publicView.scenes.every(scene => scene.choices.length === 4)).toBe(true)
        expect(JSON.stringify(publicView)).not.toMatch(/"correct(?:_option_id|OptionId)?"|"rationale"|"feedback"|"actionId"|"structural_code"/)
      }
    }
    expect(new Set(ids).size).toBe(42)
  })

  it('preserves all-zero and all-three choices and per-option missing values', () => {
    const module = loadMathSituationModule('math_parent_situations_k', 'K')
    const scene = projectMathSituationQuestions(module).scenes[0]
    const full = (value: number) => ({ mode: scene.mode, scenarioId: scene.scenarioId,
      ratings: scene.choices.map(choice => ({ optionId: choice.optionId, value })) })
    const noChoice = normalizeMathSituationFinal(module, [{ ...full(0), otherText: '我会先等一会儿' }]).scenes[0]
    expect(noChoice).toMatchObject({ otherWhenAllZero: true, otherText: '我会先等一会儿' })
    const high = normalizeMathSituationFinal(module, [full(3)]).scenes[0]
    expect(high.mode === 'independent_rating' && high.ratings.map(row => row.value)).toEqual([3, 3, 3, 3])
    expect(high).not.toHaveProperty('score')
    const partial = normalizeMathSituationFinal(module, [{ ...full(1), ratings: [
      { optionId: scene.choices[0].optionId, value: 0 },
      { optionId: scene.choices[1].optionId, value: null, missingReason: 'DECLINED' },
    ] }]).scenes[0]
    expect(partial.mode === 'independent_rating' && partial.ratings.map(row => [row.value, row.sourceMissingReason]))
      .toEqual([[0, null], [null, 'DECLINED'], [null, 'UNANSWERED'], [null, 'UNANSWERED']])
    expect(() => normalizeMathSituationFinal(module, [{ ...full(3), otherText: '无效选项' }])).toThrow()
  })

  it('records one teacher example without promoting it to a teacher score', () => {
    const module = loadMathSituationModule('math_teacher_situations_k', 'K')
    const scenarioId = module.identity.scenarioIds[0]
    const answer = (selection: unknown) => normalizeMathSituationFinal(module,
      [{ scenarioId, mode: 'single_choice', selection }]).scenes[0]
    expect(answer({ optionId: 'A' })).toMatchObject({ correct: false, selectedOptionId: 'A', feedback: { correctOptionId: 'B' } })
    expect(answer({ optionId: 'B' })).toMatchObject({ correct: true })
    expect(answer({ optionId: null, missingReason: 'NOT_EXPOSED' })).toMatchObject({ correct: null, missingReason: 'NOT_TAUGHT' })
    expect(answer({ optionId: 'B' })).not.toHaveProperty('score')
  })
})
