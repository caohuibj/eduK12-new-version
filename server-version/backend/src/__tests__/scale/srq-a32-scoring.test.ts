import { getScaleCustomScorerKeys, scoreScale } from '../../modules/scale/scale-scoring'
import { scaleDefinitionSchema } from '../../modules/scale/scale-definition'
import { scoreSrqA32, srqA32Dimensions, srqA32NativeScoring, srqA32ScorerPlugin } from '../../modules/scale/packages/srq-a32-scorer'
import { describe, expect, it } from 'vitest'
import { reportTemplateSchema, validateReportTemplateBindings } from '../../modules/measurement-content/report-template'
import { parseScaleInstrumentSourceSchema } from '../../modules/scale/onboarding/schema'
import { SCALE_INSTRUMENT_SOURCE } from '../../modules/scale/instruments/srq_a32_en/1.0.0/instrument'
import internalReport from '../../modules/scale/instruments/srq_a32_en/draft/1.0.0-descriptive.json'
import report from '../../modules/scale/instruments/srq_a32_en/draft/1.0.0-descriptive-en.json'
import { validateAudienceReport } from '../../modules/scale/library/audience-report-gate'
import { readFileSync } from 'node:fs'
import parameters from '../../modules/scale/instruments/srq_a32_en/draft/1.0.0-no-reference.json'
import { parameterPayloadSchema, standardReportPayloadEnvelopeSchema } from '../../modules/scale/component-import/contract'
import { renderDeclaredReport } from '../../modules/measurement-content/report-renderer'
import { getScaleInstrumentSource } from '../../modules/scale/onboarding/instrument-registry'
import { validateScaleInstrumentSource } from '../../modules/scale/onboarding/validate-instrument'
import { loadDeclaredScaleAssets } from '../../modules/scale/declarative/load'
import { fileURLToPath } from 'node:url'

const answer = (rows: string) => Array.from(rows.replace(/ /g, ''), value => Number(value))
const scoreKeys = ['external', 'introjected', 'identified', 'intrinsic', 'rai']

describe('Standard English 32-item academic SRQ', () => {
  it('matches the independent source key across the four prompts', () => {
    expect(srqA32Dimensions.flatMap(dimension => [...dimension.items]).sort((a, b) => a - b))
      .toEqual(Array.from({ length: 32 }, (_, i) => i + 1))
    // Official item order with autonomous reasons endorsed most strongly, then the inverse.
    const highest = answer('11414144 11414144 11414441 11411411')
    expect(scoreSrqA32(highest)).toEqual({ external: 1, introjected: 1, identified: 4, intrinsic: 4, rai: 9 })
    expect(scoreSrqA32(highest.map(score => 5 - score)))
      .toEqual({ external: 4, introjected: 4, identified: 1, intrinsic: 1, rai: -9 })
    expect(scoreSrqA32(Array(32).fill(3))).toEqual({ external: 3, introjected: 3, identified: 3, intrinsic: 3, rai: 0 })
  })

  it('retains precision in weighted means and preserves incomplete scores', () => {
    const values: (number | null)[] = Array(32).fill(1)
    values[1] = 2 // External item 2 contributes 1/9, weighted by -2.
    values[2] = 2 // Intrinsic item 3 contributes 1/7, weighted by +2.
    const complete = scoreSrqA32(values)
    expect(complete.rai).toBeCloseTo(2 / 7 - 2 / 9, 12)
    values[0] = null
    const incomplete = scoreSrqA32(values)
    expect(incomplete).toEqual({ ...complete, introjected: null, rai: null })
    expect(() => scoreSrqA32(Array(17).fill(3))).toThrow()
    for (const bad of [0, 5, 1.5, NaN, undefined]) {
      expect(() => scoreSrqA32(Array(32).fill(bad))).toThrow()
    }
  })

  it('supplies a graph and interpretations bound only to computed keys, without registering a questionnaire', () => {
    const source = parseScaleInstrumentSourceSchema(SCALE_INSTRUMENT_SOURCE)
    expect(source.candidatePreview?.status).toBe('CATALOG_ONLY')
    expect(source.executable).toBeUndefined()
    expect(source.localization?.targetLocale).toBe(report.report.audienceContract.locale)
    const template = reportTemplateSchema.parse(report.template)
    expect(parameterPayloadSchema.parse({ referencePolicy: parameters.referencePolicy, references: parameters.references })).toEqual({ referencePolicy: { type: 'none' }, references: [] })
    standardReportPayloadEnvelopeSchema.parse({ definition: report.report, parameterVersion: parameters.version, template, reportVisibility: report.reportVisibility })
    validateReportTemplateBindings(template, scoreKeys, [])
    expect(template.blocks.find(block => block.type === 'CHART')).toMatchObject({
      style: 'BAR', metricKeys: scoreKeys.slice(0, 4),
    })
    const values = scoreSrqA32(Array(32).fill(3))
    const facts = Object.entries(values).map(([metricKey, value]) => ({ metricKey, value, status: (value === null ? 'UNAVAILABLE' : 'INTERPRETABLE') as 'UNAVAILABLE' | 'INTERPRETABLE', unit: metricKey === 'rai' ? 'index' : 'mean' }))
    const result = renderDeclaredReport(template, facts, [], report.reportVisibility.audiences.respondent)
    expect(result.artworkKey).toBe(report.report.artworkKey)
    expect(result.artworkKey).not.toBe(internalReport.report.artworkKey)
    const artworkRoot = new URL('../../../../frontend/src/scale-report-artwork/', import.meta.url)
    const artwork = JSON.parse(readFileSync(new URL(result.artworkKey + '/report-artwork.json', artworkRoot), 'utf8'))
    expect(artwork.artworkKey).toBe(result.artworkKey)
    expect(artwork.hero.alt).toContain('Four equal cards')
    expect(JSON.stringify([result, artwork.hero.alt])).not.toMatch(/[\u3400-\u9fff]/u)
    expect(result.blocks).toContainEqual(expect.objectContaining({ type: 'CHART', metrics: expect.arrayContaining([expect.objectContaining({ value: 3 })]) }))
    expect(renderDeclaredReport(template, facts, [], report.reportVisibility.audiences.teacher).blocks).toEqual([])
    expect(template.blocks.filter(block => block.type === 'METRIC').map(block => block.metricKey)).toEqual(scoreKeys)
  })
  it('uses the native scale engine without installing or serving a public C', () => {
    const items = srqA32NativeScoring.itemRules.map(({ itemCode }, sortOrder) => ({
      itemCode, content: `Synthetic fixture ${sortOrder + 1}`, type: 'single', required: true,
      sortOrder, responseSetKey: 'coded', randomizeOptions: false,
    }))
    const definition = scaleDefinitionSchema.parse({
      schemaVersion: 2, respondentType: 'participant_self_report', source: {},
      versionAxes: { schemaVersion: 1, subjectKey: 'srq_a32', locale: 'en', localizationVersion: '1.0.0' },
      license: { status: 'unknown', redistribution: 'restricted' }, display: { randomizeItems: false },
      responseSets: [{ key: 'coded', options: [4, 3, 2, 1].map(score => ({value: String(score), label: String(score), score})) }],
      items, scoring: srqA32NativeScoring, report: report.report, referencePolicy: { type: 'none' },
    })
    expect(validateAudienceReport(definition)).toEqual([])
    const mismatched = scaleDefinitionSchema.parse({ ...definition, report: internalReport.report })
    expect(validateAudienceReport(mismatched).map(issue => issue.message)).toContain('AUDIENCE_LANGUAGE_QC_REQUIRED')
    const responses = answer('11414144 11414144 11414441 11411411')
    const supplied = Object.fromEntries(items.map(({ itemCode }, i) => [itemCode, String(responses[i])]))
    expect(getScaleCustomScorerKeys()).toContain(srqA32ScorerPlugin.key)
    const computed = scoreScale(definition, supplied)
    expect(Object.fromEntries(computed.scores.map(f => [f.key, f.value]))).toEqual({
      external: 1, introjected: 1, identified: 4, intrinsic: 4, rai: 9,
    })
    delete supplied.SRQA_01
    const missing = scoreScale(definition, supplied)
    expect(missing.scores.find(f => f.key === 'introjected')?.value).toBeNull()
    expect(missing.scores.find(f => f.key === 'rai')?.status).toBe('not_calculable')
    expect(missing.scores.find(f => f.key === 'external')?.value).toBe(1)
  })

})

describe('SRQ-A Simplified Chinese research version', () => {
  const key = 'srq_a32_zh_cn_research'
  const source = getScaleInstrumentSource(key, '1.0.0')!
  const definition = source.executable!.definition

  it('loads all original item positions with their activity and a four-choice truth scale', () => {
    expect(validateScaleInstrumentSource(source)).toEqual({ valid: true, issues: [] })
    expect(source.localization).toMatchObject({ sourceLocale: 'en', targetLocale: 'zh-CN', adaptationMethod: 'DIRECT_TRANSLATION', reviewStatus: 'PENDING' })
    expect(source.executable?.releaseStatus).toBe('DRAFT')
    expect(definition.items).toHaveLength(32)
    const prompts = new Set<string>()
    definition.items.forEach((item, index) => {
      expect(item.itemCode).toBe('SRQA_' + String(index + 1).padStart(2, '0'))
      const [prompt, reason] = item.content.split('\n')
      expect(prompt).toMatch(/？$/)
      expect(reason).toMatch(/。$/)
      prompts.add(prompt)
      expect(prompts.size).toBe(1 + Math.floor(index / 8))
      expect(item.randomizeOptions).toBe(false)
    })
    expect(definition.items[8].content.split('\n')[0]).toBe('我为什么做课堂上的学习任务？')
    expect(definition.items[24].content.split('\n')[0]).toBe('我为什么要努力在学校里表现好？')
    expect(definition.items[8].content).toContain('老师就不会冲我大声嚷了')
    expect(definition.items[22].content).toContain('试着回答难题')
    expect(definition.items[29].content).toContain('努力在学校里表现好')
    expect(definition.responseSets[0].options.map(option => [option.label, option.score])).toEqual([
      ['非常符合我', 4], ['有点符合我', 3], ['不太符合我', 2], ['完全不符合我', 1],
    ])
    const values = Object.fromEntries(definition.items.map(item => [item.itemCode, '2']))
    delete values.SRQA_01
    const scores = scoreScale(definition, values).scores
    expect(scores.map(metric => metric.value)).toEqual([2, null, 2, 2, null])
    expect(scores.map(metric => metric.label)).toEqual(['外在调节', '内摄调节', '认同调节', '内在动机', '相对自主指数'])
  })

  it('binds the Chinese picture and explanations to the student report in an unpublished candidate', () => {
    const root = fileURLToPath(new URL('../../modules/scale/instruments', import.meta.url))
    const assets = loadDeclaredScaleAssets(root, [key])
    expect(assets.releases).toHaveLength(0)
    const candidate = assets.candidates.find(entry => entry.parts.REPORT.version === '1.0.0-zh-cn-descriptive')!
    expect(candidate.parts.PARAMETERS.version).toBe('none-v1')
    expect(validateAudienceReport(candidate.definition)).toEqual([])
    expect(candidate.definition.report.audienceContract?.locale).toBe('zh-CN')
    expect(candidate.template?.artworkKey).toBe(key + '/1.0.0/1.0.0-zh-cn-descriptive')
    expect(candidate.template?.blocks.filter(b => b.type === 'METRIC').map(b => b.metricKey)).toEqual(scoreKeys)
    expect(candidate.effectiveDisclosure?.audiences.teacher?.numericScores).toBe(false)
  })
})
