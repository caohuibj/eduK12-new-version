import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import { checkDeclaredScaleImport, checkDeclaredScaleReleases } from '../../modules/scale/declarative/check'
import { getScaleInstrumentSource } from '../../modules/scale/onboarding/instrument-registry'
import { validateScaleInstrumentSource } from '../../modules/scale/onboarding/validate-instrument'
import { ScaleAnswerValidationError, scoreScale } from '../../modules/scale/scale-scoring'

const root = resolve(__dirname, '../../modules/scale/instruments')
const fullKey = 'wihic56_actual_zh_cn_lower_secondary_student'
const contentVersion = '1.0.0'
const dimensions = [
  'student_cohesiveness', 'teacher_support', 'involvement', 'investigation', 'task_orientation', 'cooperation', 'equity',
] as const
const fullSource = () => getScaleInstrumentSource(fullKey, contentVersion)!
const keys = dimensions.map(dimension => ['wihic', dimension, 'actual_zh_cn_lower_secondary_student'].join('_'))

test.each([...keys, fullKey])('%s validates and renders the declared Chinese student candidate', key => {
  const complete = key === fullKey
  const report = complete ? '1.0.0-student-illustrated' : '1.1.0-student-illustrated'
  const source = getScaleInstrumentSource(key, contentVersion)!
  expect(source.executable).toMatchObject({ releaseStatus: 'DRAFT', contentLocale: 'zh-CN' })
  expect(source.applicability?.subject).toEqual({ ageMonths: { minInclusive: 144, maxExclusive: 192 }, grades: ['7', '8', '9'] })
  expect(validateScaleInstrumentSource(source, { requireInstruction: true }).valid).toBe(true)
  const checked = checkDeclaredScaleImport(root, key, contentVersion, 'none-v1', report, { chinese: true })
  expect(checked).toMatchObject({
    itemCount: complete ? 56 : 8,
    scores: complete ? dimensions : [dimensions[keys.indexOf(key)]],
    audiences: ['respondent', 'subject'],
    referencePolicy: 'none',
    artwork: [key, contentVersion, report].join('/'),
    language: { contentLocale: 'zh-CN', instructionLocale: 'zh-CN', reportLocale: 'zh-CN' },
  })
  expect(checked.trials).toHaveLength(3)
  expect(checkDeclaredScaleReleases(root, { toolKeys: [key] })).toEqual([])
})

test('the full form preserves canonical positions, source wording and scoring from all seven source dimensions', () => {
  const definition = fullSource().executable!.definition
  const positionCodes = Array.from({ length: 56 }, (_, index) => 'WIHIC' + String(index + 1).padStart(2, '0'))
  expect(definition.items.map(item => item.itemCode)).toEqual(positionCodes)
  expect(definition.items.map(item => item.sortOrder)).toEqual(positionCodes.map((_, index) => index))
  expect(definition.display?.randomizeItems).toBe(false)
  expect(definition.responseSets).toEqual([{
    key: 'appendix_a_frequency',
    options: ['几乎从不', '很少', '有时', '经常', '几乎总是'].map((label, index) => ({
      value: String(index + 1), score: index + 1, label,
    })),
  }])
  keys.forEach((key, index) => {
    const subscale = getScaleInstrumentSource(key, contentVersion)!.executable!.definition
    expect(definition.items.slice(index * 8, (index + 1) * 8).map(({ sortOrder: _, ...item }) => item))
      .toEqual(subscale.items.map(({ sortOrder: _, ...item }) => item))
    expect(definition.scoring.scores[index]).toEqual(subscale.scoring.scores[0])
  })
  expect(definition.scoring.itemRules.map(rule => rule.transform.type)).toEqual(positionCodes.map(() => 'identity'))
  expect(definition.scoring.scores.map(score => score.type)).toEqual(dimensions.map(() => 'dimension'))
})

test('full form gives independent raw means, suppresses only the incomplete dimension and rejects invalid responses', () => {
  const { definition } = fullSource().executable!
  const values = ['1', '2', '3', '4', '5', '2', '4']
  const answers = definition.items.map(({ itemCode }, index) => ({
    itemCode,
    responseValue: index === 16 ? '4' : values[Math.floor(index / 8)],
  }))
  const mixed = scoreScale(definition, answers)
  expect(mixed.quality.status).toBe('interpretable')
  expect(mixed.scores.map(score => score.value)).toEqual([1, 2, 3.125, 4, 5, 2, 4])
  const incomplete = scoreScale(definition, answers.filter(answer => answer.itemCode !== 'WIHIC17'))
  expect(incomplete.quality.status).toBe('invalid')
  expect(incomplete.scores.map(score => score.value)).toEqual([1, 2, null, 4, 5, 2, 4])
  expect(incomplete.scores[2]).toMatchObject({ status: 'not_calculable', prorated: false })
  expect(() => scoreScale(definition, [{ itemCode: 'WIHIC01', responseValue: '6' }])).toThrow(ScaleAnswerValidationError)
})
