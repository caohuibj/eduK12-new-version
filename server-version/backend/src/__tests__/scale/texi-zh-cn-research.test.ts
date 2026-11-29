import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { renderDeclaredReport } from '../../modules/measurement-content/report-renderer'
import { checkDeclaredScaleImport } from '../../modules/scale/declarative/check'
import { loadDeclaredScaleAssets } from '../../modules/scale/declarative/load'
import { SCALE_INSTRUMENT_SOURCE as selfBaseline } from '../../modules/scale/instruments/texi_self_en/1.0.0/instrument'
import { SCALE_INSTRUMENT_SOURCE as selfChinese } from '../../modules/scale/instruments/texi_self_zh_cn_research/1.0.0/instrument'
import { SCALE_INSTRUMENT_SOURCE as parentChinese } from '../../modules/scale/instruments/texi_parent_zh_cn_research/1.0.0/instrument'
import { SCALE_INSTRUMENT_SOURCE as teacherChinese } from '../../modules/scale/instruments/texi_teacher_zh_cn_research/1.0.0/instrument'
import { validateScaleInstrumentSource } from '../../modules/scale/onboarding/validate-instrument'
import { TEXI_PARENT_EN_V1_PACKAGE, TEXI_TEACHER_EN_V1_PACKAGE } from '../../modules/scale/packages/texi-en-v1'
import { evaluateInstrumentEligibility } from '../../modules/scale/policy/eligibility'
import { scoreScale } from '../../modules/scale/scale-scoring'
import type { ScaleDefinitionV2 } from '../../modules/scale/scale-definition'

const instrumentRoot = resolve(__dirname, '../../modules/scale/instruments')
const reportVersion = '1.0.0-zh-cn-descriptive'
const parameterVersion = 'none-v1'

const editions = [
  { label: 'self', source: selfChinese, original: selfBaseline.executable!.definition, respondent: 'SELF', ownSubjectReport: true, teacherReport: false },
  { label: 'parent', source: parentChinese, original: TEXI_PARENT_EN_V1_PACKAGE.definition, respondent: 'PARENT', ownSubjectReport: false, teacherReport: false },
  { label: 'teacher', source: teacherChinese, original: TEXI_TEACHER_EN_V1_PACKAGE.definition, respondent: 'TEACHER', ownSubjectReport: false, teacherReport: true },
] as const

function scoringRules(scoring: ScaleDefinitionV2['scoring']) {
  return {
    ...scoring,
    scores: scoring.scores.map(({ label: _label, description: _description, ...rule }) => rule),
  }
}

describe.each(editions)('TEXI simplified Chinese $label research edition', ({ source, original, respondent, ownSubjectReport, teacherReport }) => {
  it('keeps the exact 20-item source order, five options, role and executable scoring semantics', () => {
    const { definition, contentLocale, releaseStatus } = source.executable!
    expect({ contentLocale, releaseStatus }).toEqual({ contentLocale: 'zh-CN', releaseStatus: 'DRAFT' })
    expect(source.instruction?.language).toBe('zh-CN')
    expect(source.localization?.translationSource).toContain('Angela Siu')
    expect(validateScaleInstrumentSource(source, { requireInstruction: true, executeGoldenCases: true }).issues.filter(issue => issue.severity === 'error')).toEqual([])
    expect(definition.respondentType).toBe(original.respondentType)
    expect(definition.items).toHaveLength(20)
    expect(definition.items.map(item => [item.itemCode, item.sortOrder, item.required]))
      .toEqual(original.items.map(item => [item.itemCode, item.sortOrder, item.required]))
    expect(definition.items.every(item => /\p{Script=Han}/u.test(item.content))).toBe(true)
    expect(definition.responseSets[0].options.map(option => [option.label, option.score])).toEqual([
      ['完全不正确', 1], ['不正确', 2], ['部分正确', 3], ['正确', 4], ['完全正确', 5],
    ])
    expect(scoringRules(definition.scoring)).toEqual(scoringRules(original.scoring))

    const facts = { respondentType: respondent, subject: { ageMonths: 156 }, availableContextKeys: [] }
    expect(evaluateInstrumentEligibility(source.applicability!, facts).outcome).toBe('ELIGIBLE')
    expect(evaluateInstrumentEligibility(source.applicability!, { ...facts, subject: { ageMonths: 239 } }).outcome).toBe('ELIGIBLE')
    expect(evaluateInstrumentEligibility(source.applicability!, { ...facts, subject: { ageMonths: 240 } }).outcome).toBe('INELIGIBLE')
    expect(evaluateInstrumentEligibility(source.applicability!, { ...facts, respondentType: respondent === 'SELF' ? 'TEACHER' : 'SELF' }).outcome).toBe('INELIGIBLE')
  })

  it('assigns asymmetric and incomplete responses to the correct dimensions and keeps other complete dimensions', () => {
    const definition = source.executable!.definition
    const answers = definition.items.map(({ itemCode }) => ({
      itemCode,
      responseValue: itemCode === 'TEXI-13' || itemCode === 'TEXI-20' ? '5' : '1',
    }))
    const values = (input: typeof answers) => Object.fromEntries(scoreScale(definition, input).scores.map(score => [score.key, score.value]))
    const working = 13 / 9
    const inhibition = 15 / 11
    const total = respondent === 'SELF' ? {} : { total_mean: 1.4 }
    expect(values(answers)).toEqual({ working_memory: working, inhibition, ...total })
    const incomplete = respondent === 'SELF' ? {} : { total_mean: null }
    expect(values(answers.filter(answer => answer.itemCode !== 'TEXI-13'))).toEqual({ working_memory: null, inhibition, ...incomplete })
    expect(values(answers.filter(answer => answer.itemCode !== 'TEXI-20'))).toEqual({ working_memory: working, inhibition: null, ...incomplete })
  })

  it('checks the real Chinese C/P/R, illustrations and the reporting boundary without a release', () => {
    const { instrumentKey, instrumentVersion } = source.identity
    const { candidates, releases } = loadDeclaredScaleAssets(instrumentRoot, [instrumentKey])
    expect(releases).toEqual([])
    const candidate = candidates.find(value => value.parts.REPORT.version === reportVersion)!
    expect(candidate?.template).toBeTruthy()
    const result = checkDeclaredScaleImport(instrumentRoot, instrumentKey, instrumentVersion, parameterVersion, reportVersion, { chinese: true })
    expect(result.language).toEqual({ contentLocale: 'zh-CN', instructionLocale: 'zh-CN', reportLocale: 'zh-CN' })
    expect(result.itemCount).toBe(20)
    expect(result.referencePolicy).toBe('none')
    expect(result.artwork).toBe(instrumentKey + '/1.0.0/' + reportVersion)
    expect(result.trials).toHaveLength(3)

    const policy = candidate.effectiveDisclosure!.audiences
    const facts = result.scores.map(metricKey => ({ metricKey, value: 3, unit: '均分', status: 'INTERPRETABLE' as const }))
    const render = (audience: 'respondent' | 'subject' | 'teacher' | 'researcher') =>
      renderDeclaredReport(candidate.template!, facts, [], policy[audience])
    expect(render('respondent')).toMatchObject({ artworkKey: result.artwork, blocks: expect.arrayContaining([expect.objectContaining({ type: 'TEXT' })]) })
    expect(Boolean(render('subject').artworkKey)).toBe(ownSubjectReport)
    expect(Boolean(render('teacher').artworkKey)).toBe(teacherReport)
    if (!ownSubjectReport) expect(render('subject').blocks).toEqual([])
    if (!teacherReport) expect(render('teacher').blocks).toEqual([])
    expect(render('researcher').blocks).not.toContainEqual(expect.objectContaining({ type: 'TEXT' }))
    for (const value of Object.values(policy)) {
      expect(value).toMatchObject({ rawAnswers: false, itemScores: false, references: false })
    }
  })
})

it('uses the distinct self-report form and shares only the source wording between observer roles', () => {
  const selfItems = selfChinese.executable!.definition.items.map(item => item.content)
  const parentItems = parentChinese.executable!.definition.items.map(item => item.content)
  const teacherItems = teacherChinese.executable!.definition.items.map(item => item.content)
  expect(selfItems).not.toEqual(parentItems)
  expect(parentItems).toEqual(teacherItems)
  expect(parentChinese.instruction?.text).not.toEqual(teacherChinese.instruction?.text)
})
