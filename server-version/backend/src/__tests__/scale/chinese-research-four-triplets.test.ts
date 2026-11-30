import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assertDeclaredScaleArtwork } from '../../modules/scale/declarative/check'
import { loadDeclaredScaleAssets } from '../../modules/scale/declarative/load'
import { getScaleInstrumentSource } from '../../modules/scale/onboarding/instrument-registry'
import { evaluateInstrumentEligibility } from '../../modules/scale/policy/eligibility'
import { scoreScale } from '../../modules/scale/scale-scoring'
import { computeDeclaredStandardTrial } from '../../modules/survey/standard-triplet.trial'

const cases = [
  { key: 'bat23_2020_zh_cn_research', upstream: 'bat23_2020_en', upstreamVersion: '1.0.0',
    count: 23, metric: 'burnout_core', scores: [1, 3, 5] },
  { key: 'copsoq3_job_satisfaction_zh_cn_research', upstream: 'copsoq3_job_satisfaction_en', upstreamVersion: '1.0.0',
    count: 3, metric: 'job_satisfaction', scores: [100, 50, 0] },
  { key: 'ctas2_cognitive_zh_cn_research', upstream: 'ctas2_cognitive_en', upstreamVersion: '1.0.1',
    count: 24, metric: 'cognitive_test_anxiety', scores: [24, 48, 96] },
  { key: 'jcq_zh_cn_research', upstream: 'jcq_en', upstreamVersion: '1.0.0',
    count: 15, metric: 'total_job_crafting', scores: [1, 3, 6] },
]

const root = resolve(__dirname, '../../../../..')
const tools = resolve(__dirname, '../../modules/scale/instruments')

describe('four Simplified Chinese research forms derived from exact English forms', () => {
  it.each(cases)('preserves the English version scoring and verifies C/P/R for $key', ({ key, upstream, upstreamVersion, count, metric, scores }) => {
    const source = getScaleInstrumentSource(key, '1.0.0')
    const original = getScaleInstrumentSource(upstream, upstreamVersion)?.executable?.definition
    if (!source?.executable || !source.applicability || !original) throw new Error('Missing form')
    const { definition } = source.executable
    expect(source.executable.releaseStatus).toBe('DRAFT')
    expect(source.executable.contentLocale).toBe('zh-CN')
    expect(source.localization?.reviewStatus).toBe('PENDING')
    expect(source.instruction?.language).toBe('zh-CN')
    expect(definition.respondentType).toBe('ADULT_SELF')
    expect(definition.items).toHaveLength(count)
    expect(definition.items.every(item => /\p{Script=Han}/u.test(item.content) && item.required && !item.randomizeOptions)).toBe(true)
    expect(definition.items.map(({ content, ...item }) => item))
      .toEqual(original.items.map(({ content, ...item }) => item))
    expect(definition.responseSets[0].options.map(({ value, score }) => ({ value, score })))
      .toEqual(original.responseSets[0].options.map(({ value, score }) => ({ value, score })))
    expect(definition.scoring.itemRules).toEqual(original.scoring.itemRules)
    expect(definition.scoring.defaultMissingPolicy).toEqual({ type: 'complete_required' })
    expect(definition.scoring.scores.map(({ label, description, ...score }) => score))
      .toEqual(original.scoring.scores.map(({ label, description, ...score }) => score))

    const options = definition.responseSets[0].options
    const answers = definition.items.map(({ itemCode }, i) => ({ itemCode, responseValue: options[i % options.length].value }))
    const result = (scores: ReturnType<typeof scoreScale>) => scores.scores.map(({ label, description, ...score }) => score)
    expect(result(scoreScale(definition, answers))).toEqual(result(scoreScale(original, answers)))
    const missing = scoreScale(definition, answers.slice(0, -1))
    expect(missing.scores.find(score => score.key === metric)?.value).toBeNull()
    expect(missing.quality.status).toBe('invalid')

    for (const ageMonths of [undefined, 215, 216]) {
      const decision = evaluateInstrumentEligibility(source.applicability, {
        respondentType: 'SELF', subject: { ageMonths }, availableContextKeys: [],
      })
      expect(decision.outcome).toBe(ageMonths === undefined ? 'INDETERMINATE' : ageMonths < 216 ? 'INELIGIBLE' : 'ELIGIBLE')
    }
    const { releases, candidates } = loadDeclaredScaleAssets(tools, [key])
    expect(releases).toEqual([])
    expect(candidates).toHaveLength(1)
    const [triplet] = candidates
    expect(triplet.parts.PARAMETERS.version).toBe('none-v1')
    expect(triplet.parts.REPORT.version).toBe('1.0.0-descriptive')
    expect(triplet.definition.referencePolicy).toEqual({ type: 'none' })
    expect(triplet.definition.report.interpretations.every(entry => entry.source.type === 'score_only' && !entry.bands.length)).toBe(true)
    expect(triplet.effectiveDisclosure?.audiences.teacher?.numericScores).toBe(false)
    assertDeclaredScaleArtwork(triplet, root)
    const trials = computeDeclaredStandardTrial(triplet)
    expect(trials.map(trial => trial.scores.scores.find(score => score.key === metric)?.value)).toEqual(scores)
    expect(trials.every(trial => trial.report?.artworkKey === key + '/1.0.0/1.0.0-descriptive')).toBe(true)
  })

  it('retains the BAT item 9 direction, the three Middle JS items and the adult CTAS-2 version boundary', () => {
    const form = (key: string) => getScaleInstrumentSource(key, '1.0.0')?.executable?.definition
    const bat = form('bat23_2020_zh_cn_research')
    expect(bat?.items[8].content).toContain('很难')
    expect(bat?.scoring.itemRules[8].transform.type).toBe('identity')
    const js = form('copsoq3_job_satisfaction_zh_cn_research')
    expect(js?.items.map(item => item.itemCode)).toEqual(['COPSOQ-JS1', 'COPSOQ-JS4', 'COPSOQ-JS5'])
    expect(js?.responseSets[0].options[2].label).toBe('中立')
    expect(form('ctas2_cognitive_zh_cn_research')?.items.slice(-1)[0].itemCode).toBe('CTAS2-24')
    expect(form('jcq_zh_cn_research')?.source.citation).toContain('Job Crafting Questionnaire')
  })
})
