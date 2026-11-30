import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveScaleReference } from '../../modules/assessment-reference/reference'
import { renderDeclaredReport } from '../../modules/measurement-content/report-renderer'
import { checkDeclaredScaleImport, checkDeclaredScaleReleases } from '../../modules/scale/declarative/check'
import { loadDeclaredScaleAssets } from '../../modules/scale/declarative/load'
import { SCALE_INSTRUMENT_REGISTRY } from '../../modules/scale/onboarding/instrument-registry'
import { ScaleAnswerValidationError, scoreScale } from '../../modules/scale/scale-scoring'

const root = resolve(__dirname, '../../modules/scale/instruments')
const contentVersion = '1.0.0'
const reportVersion = '1.0.0-student-illustrated'
const childScales = [
  { toolKey: 'scared41_child_zh_cn_research', count: 41, labels: ['无', '有时', '经常'],
    maxima: [82, 26, 18, 16, 14, 8], mixed: [41, 10, 13, 10, 5, 3], missing: [0, 1] },
  { toolKey: 'smfq13_child_zh_cn_research', count: 13, labels: ['不符合', '有时符合', '符合'],
    maxima: [26], mixed: [13], missing: [0] },
  { toolKey: 'rcads25_youth_ucla2024_zh_cn', count: 25, labels: ['从来没有', '有时会', '经常', '总是'],
    maxima: [75, 45, 30], mixed: [41, 28, 13], missing: [0, 2] },
] as const

function combination(toolKey: string, report = reportVersion) {
  const entry = loadDeclaredScaleAssets(root, [toolKey]).candidates.find(candidate => candidate.parts.REPORT.version === report)
  if (!entry || !entry.template) throw new Error('Expected a registered C/P/R with a report')
  return { ...entry, template: entry.template }
}

describe('Step 2 emotional-symptom child forms', () => {
  it.each(childScales)('runs the actual Chinese content, scoring, reports and default visibility for $toolKey', fixture => {
    const { toolKey, count, labels, maxima, mixed, missing } = fixture
    const verified = checkDeclaredScaleImport(root, toolKey, contentVersion, 'none-v1', reportVersion, { chinese: true })
    expect(verified).toMatchObject({
      itemCount: count, referencePolicy: 'none',
      language: { contentLocale: 'zh-CN', instructionLocale: 'zh-CN', reportLocale: 'zh-CN' },
      audiences: ['respondent', 'subject'],
    })
    expect(verified.trials).toHaveLength(3)
    const source = SCALE_INSTRUMENT_REGISTRY.getSource(toolKey, contentVersion)
    expect(source?.executable?.releaseStatus).toBe('DRAFT')
    expect(source?.applicability?.respondentTypes).toEqual(['SELF'])
    expect(checkDeclaredScaleReleases(root, { toolKeys: [toolKey] })).toEqual([])

    const triplet = combination(toolKey)
    const definition = triplet.definition
    expect(new Set(definition.items.map(item => item.content)).size).toBe(count)
    expect(definition.items.every((item, index) => item.sortOrder === index + 1)).toBe(true)
    expect(definition.responseSets[0].options.map(option => option.label)).toEqual(labels)
    expect(definition.scoring.itemRules.every(rule => rule.transform.type === 'identity')).toBe(true)
    const max = labels.length - 1
    const answers = (valueAt: (position: number) => number) => definition.items.map((item, index) => ({
      itemCode: item.itemCode, responseValue: valueAt(index + 1),
    }))
    expect(scoreScale(definition, answers(() => max)).scores.map(score => score.value)).toEqual(maxima)
    expect(scoreScale(definition, answers(() => 0)).scores.map(score => score.value)).toEqual(maxima.map(() => 0))
    const result = scoreScale(definition, answers(index => (index + Math.floor(index / 4)) % (max + 1)))
    expect(result.scores.map(score => score.value)).toEqual(mixed)
    const incomplete = scoreScale(definition, answers(() => 1).slice(1))
    expect(incomplete.scores.flatMap((score, index) => score.value === null ? [index] : [])).toEqual(missing)
    expect(incomplete.scores.every(score => !score.prorated)).toBe(true)
    expect(() => scoreScale(definition, answers(() => max + 1))).toThrow(ScaleAnswerValidationError)

    const facts = result.scores.map(score => ({
      metricKey: score.key, value: score.value, status: 'INTERPRETABLE' as const, unit: 'points',
    }))
    const respondent = triplet.effectiveDisclosure?.audiences.respondent
    expect(respondent).toMatchObject({ numericScores: true, references: false, itemScores: false, rawAnswers: false })
    const report = renderDeclaredReport(triplet.template, facts, [], respondent)
    expect(report.artworkKey).toBe(verified.artwork)
    expect(report.blocks).toContainEqual(expect.objectContaining({ type: 'METRIC', value: mixed[0] }))
    expect(report.limitations).toContainEqual(expect.stringContaining('答案由你自己选'))
    const thresholdText = /[≥＞]\s*\d+|美国旧版|中国城市|9题版|T分|界值|阈值/
    expect(JSON.stringify(report)).not.toMatch(thresholdText)
    expect(JSON.stringify(source?.executable?.definition.report)).not.toMatch(thresholdText)
    for (const audience of ['teacher', 'researcher'] as const) {
      const visibility = triplet.effectiveDisclosure?.audiences[audience]
      expect(visibility).toMatchObject({ numericScores: false, rawAnswers: false, itemScores: false })
      const hidden = renderDeclaredReport(triplet.template, facts, [], visibility)
      expect(hidden.artworkKey).toBeUndefined()
      expect(hidden.blocks).toEqual([])
    }
  })

  it('matches the separate China urban SCARED historical reference at 22/23 with proper context', () => {
    const toolKey = 'scared41_child_zh_cn_research'
    const historical = combination(toolKey, '1.0.0-cn-urban23-research')
    expect(historical.parts.PARAMETERS.version).toBe('1.0.0-cn-urban23')
    const student = historical.effectiveDisclosure?.audiences.respondent
    const researcher = historical.effectiveDisclosure?.audiences.researcher
    expect(student).toMatchObject({ numericScores: false, individualInterpretations: false, references: false })
    expect(researcher).toMatchObject({ numericScores: true, individualInterpretations: true, references: true })
    const context = { ageMonthsAtFreeze: 144, gradeLevel: '6' as const, primaryLanguage: 'zh-CN', countryOrRegion: 'CN' }
    for (const [total, band] of [[22, 'under23'], [23, 'from23']] as const) {
      const answers = historical.definition.items.map((item, index) => ({
        itemCode: item.itemCode, responseValue: index < total ? 1 : 0,
      }))
      const { scores: [score] } = scoreScale(historical.definition, answers)
      const input = {
        policy: historical.definition.referencePolicy, references: historical.references,
        instrumentKey: toolKey, instrumentVersion: contentVersion, scoringVersion: '1.0.0', score,
      }
      const reference = resolveScaleReference({ ...input, context })[0]
      expect(reference).toMatchObject({ status: 'available', criterionBand: { key: band } })
      const metrics = [{ metricKey: score.key, value: score.value, status: 'INTERPRETABLE' as const, unit: 'points' }]
      const references = [{
        metricKey: score.key, referenceKind: 'criterion_threshold' as const,
        status: 'AVAILABLE' as const, bandKey: reference.criterionBand?.key ?? null,
      }]
      const researchOutput = renderDeclaredReport(historical.template, metrics, references, researcher)
      expect(researchOutput.blocks).toContainEqual(expect.objectContaining({ type: 'REFERENCE_BAND', bandKey: band }))
      const studentOutput = renderDeclaredReport(historical.template, metrics, references, student)
      expect(studentOutput.blocks).toEqual([])
      expect(studentOutput.artworkKey).toBeUndefined()
      expect(JSON.stringify(studentOutput)).not.toMatch(/[≥＞]|23/)
      expect(resolveScaleReference(input)[0]).toMatchObject({ status: 'unavailable', unavailableReason: 'missing_context' })
      expect(resolveScaleReference({ ...input, context: { ...context, countryOrRegion: 'US' } })[0])
        .toMatchObject({ status: 'unavailable', unavailableReason: 'no_population_match' })
    }
  })
})
