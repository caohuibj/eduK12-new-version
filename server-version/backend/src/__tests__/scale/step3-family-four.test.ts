import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { renderDeclaredReport } from '../../modules/measurement-content/report-renderer'
import { checkDeclaredScaleImport } from '../../modules/scale/declarative/check'
import { loadDeclaredScaleAssets } from '../../modules/scale/declarative/load'
import { getScaleInstrumentSource } from '../../modules/scale/onboarding/instrument-registry'
import { validateScaleInstrumentSource } from '../../modules/scale/onboarding/validate-instrument'
import { evaluateInstrumentEligibility } from '../../modules/scale/policy/eligibility'
import { scoreScale } from '../../modules/scale/scale-scoring'
import type { ScaleDefinitionV2 } from '../../modules/scale/scale-definition'

const catalog = resolve(__dirname, '../../modules/scale/instruments')
const report = '1.3.0-illustrated'
const parameters = 'none-v1'
const keys = {
  apq: 'apq42_parent_global_zh_cn_research',
  bpses: 'bpses5_zh_cn_research',
  pba: 'pba23_2018_zh_cn',
  djgls: 'djgls6_zh_cn_research',
} as const

const facts = [
  { key: keys.apq, version: '1.1.0', n: 42, age: 72, respondent: 'PARENT', reportAudiences: ['respondent'] },
  { key: keys.bpses, version: '1.0.0', n: 5, age: 216, respondent: 'SELF', reportAudiences: ['respondent','subject'] },
  { key: keys.pba, version: '1.1.0', n: 23, age: 216, respondent: 'SELF', reportAudiences: ['respondent','subject'] },
  { key: keys.djgls, version: '1.1.0', n: 6, age: 216, respondent: 'SELF', reportAudiences: ['respondent','subject'] },
] as const

function answersFor(definition: ScaleDefinitionV2, choose: (index: number) => string) {
  return definition.items.map(({ itemCode }, index) => ({ itemCode, responseValue: choose(index + 1) }))
}

function valuesFor(definition: ScaleDefinitionV2, answers: ReturnType<typeof answersFor>) {
  return Object.fromEntries(scoreScale(definition, answers).scores.map(({ key, value }) => [key, value]))
}

function getDefinition(tool: keyof typeof keys) {
  const factsForTool = facts.find(({ key }) => key === keys[tool])!
  return getScaleInstrumentSource(factsForTool.key, factsForTool.version)!.executable!.definition
}

describe.each(facts)('Chinese family research combination $key', ({ key, version, n, age, respondent, reportAudiences }) => {
  it('loads the real Chinese draft, three trials, exact report audience, and real image', () => {
    const source = getScaleInstrumentSource(key, version)!
    const ageFacts = { respondentType: respondent, subject: { ageMonths: age }, availableContextKeys: [] }
    expect(evaluateInstrumentEligibility(source.applicability!, ageFacts).outcome).toBe('ELIGIBLE')
    expect(evaluateInstrumentEligibility(source.applicability!, { ...ageFacts, subject: { ageMonths: age - 1 } }).outcome).toBe('INELIGIBLE')
    expect(evaluateInstrumentEligibility(source.applicability!, { ...ageFacts, respondentType: 'TEACHER' }).outcome).toBe('INELIGIBLE')
    if (respondent === 'PARENT') {
      expect(evaluateInstrumentEligibility(source.applicability!, { ...ageFacts, subject: { ageMonths: 168 } }).outcome).toBe('INELIGIBLE')
    }

    expect(validateScaleInstrumentSource(source, { requireInstruction: true, executeGoldenCases: true }).issues.filter(issue => issue.severity === 'error')).toEqual([])
    const result = checkDeclaredScaleImport(catalog, key, version, parameters, report, { chinese: true })
    expect(result).toMatchObject({
      itemCount: n, referencePolicy: 'none', audiences: reportAudiences,
      language: { contentLocale: 'zh-CN', instructionLocale: 'zh-CN', reportLocale: 'zh-CN' },
      artwork: key + '/' + version + '/' + report,
    })
    expect(result.trials).toHaveLength(3)
    const { candidates, releases } = loadDeclaredScaleAssets(catalog, [key])
    expect(releases).toEqual(key === keys.bpses ? [expect.objectContaining({
      releaseKey: 'bpses5_zh_cn_research-2026-12',
      state: 'ONLINE',
      allowedEntries: ['SURVEY'],
      contentVersion: version,
      parameterVersion: parameters,
      reportVersion: '1.3.1-illustrated',
    })] : [])
    const candidate = candidates.find(value => value.combinationHash === result.combinationHash)!
    const visibility = candidate.effectiveDisclosure!.audiences
    const metrics = result.scores.map(metricKey => ({ metricKey, value: 4, unit: '分', status: 'INTERPRETABLE' as const }))
    const enabled = renderDeclaredReport(candidate.template!, metrics, [], visibility.respondent)
    expect(enabled).toMatchObject({ artworkKey: result.artwork, blocks: expect.arrayContaining([expect.objectContaining({ type: 'TEXT' })]) })
    expect(renderDeclaredReport(candidate.template!, metrics, [], visibility.teacher).blocks).toEqual([])
    expect(renderDeclaredReport(candidate.template!, metrics, [], visibility.researcher).blocks).toEqual([])
  })
})

it('APQ keeps five separate sums and the seven unscored discipline items', () => {
  const definition = getDefinition('apq')
  expect(definition.items).toHaveLength(42)
  expect(definition.responseSets[0].options.map(option => option.score)).toEqual([1,2,3,4,5])
  const other = new Set([34,36,37,39,40,41,42])
  const answers = answersFor(definition, index => other.has(index) ? '5' : '1')
  expect(valuesFor(definition, answers)).toEqual({
    involvement:10, positive_parenting:6, poor_monitoring:10, inconsistent_discipline:6, corporal_punishment:3,
  })
  expect(valuesFor(definition, answersFor(definition, index => [33,35,38].includes(index) ? '5' : '1')).corporal_punishment).toBe(15)
  expect(valuesFor(definition, answers.filter(a => a.itemCode !== 'APQ42_01'))).toMatchObject({
    involvement:null, positive_parenting:6, corporal_punishment:3,
  })
})

it('BPSES sums its final five items without reintroducing the draft reverse keys or dimensions', () => {
  const definition = getDefinition('bpses')
  const answers = answersFor(definition, index => String(index))
  expect(definition.scoring.itemRules.every(rule => rule.transform.type === 'identity')).toBe(true)
  expect(valuesFor(definition, answers)).toEqual({ total:15 })
  expect(valuesFor(definition, answers.slice(1))).toEqual({ total:null })
})

it('PBA preserves the 23-item frequency totals and the four original group sizes', () => {
  const definition = getDefinition('pba')
  const answers = answersFor(definition, () => '6')
  expect(definition.responseSets[0].options.map(option => option.score)).toEqual([0,1,2,3,4,5,6])
  expect(valuesFor(definition, answers)).toEqual({
    parental_burnout:138, exhaustion:54, contrast_previous_self:36, fed_up:30, emotional_distancing:18,
  })
  expect(valuesFor(definition, answers.slice(1))).toMatchObject({ parental_burnout:null, exhaustion:null, fed_up:30 })
})

it('DJGLS handles negated and positive prompts through their own option scores and counts all middles', () => {
  const definition = getDefinition('djgls')
  expect(valuesFor(definition, answersFor(definition, index => index <= 3 ? 'no' : 'yes'))).toEqual({
    loneliness:0, emotional:0, social:0,
  })
  expect(valuesFor(definition, answersFor(definition, () => 'middle'))).toEqual({
    loneliness:6, emotional:3, social:3,
  })
  expect(valuesFor(definition, answersFor(definition, () => 'middle').slice(0,-1))).toEqual({
    loneliness:null, emotional:3, social:null,
  })
})
