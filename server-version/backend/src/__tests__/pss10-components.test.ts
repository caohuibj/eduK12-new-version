import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { renderDeclaredReport } from '../modules/measurement-content/report-renderer'
import { assertDeclaredScaleArtwork, checkDeclaredScaleReleases } from '../modules/scale/declarative/check'
import { loadDeclaredScaleAssets } from '../modules/scale/declarative/load'
import { SCALE_INSTRUMENT_SOURCE as historical } from '../modules/scale/instruments/pss10_zh_cn/1.0.0/instrument'
import { SCALE_INSTRUMENT_SOURCE as source } from '../modules/scale/instruments/pss10_zh_cn/1.1.0/instrument'
import releases from '../modules/scale/instruments/pss10_zh_cn/releases.json'
import { previewScaleInstrument } from '../modules/scale/onboarding/preview'
import { parseScaleInstrumentSourceSchema } from '../modules/scale/onboarding/schema'
import { validateScaleInstrumentSource } from '../modules/scale/onboarding/validate-instrument'
import { evaluateInstrumentEligibility } from '../modules/scale/policy/eligibility'
import { ScaleAnswerValidationError, scoreScale } from '../modules/scale/scale-scoring'
import { computeDeclaredStandardTrial } from '../modules/survey/standard-triplet.trial'

const { identity, executable, applicability, instruction } = parseScaleInstrumentSourceSchema(source)
if (!executable || !applicability || !instruction) throw new Error('PSS-10 research source is incomplete')

const repoRoot = resolve(__dirname, '../../../..')
const instrumentsDirectory = resolve(__dirname, '../modules/scale/instruments')
const { definition } = executable
const answers = (values: number[]) => values.map((responseValue, i) => ({
  itemCode: definition.items[i].itemCode,
  responseValue,
}))

describe('PSS-10 original Simplified Chinese research draft', () => {
  it('matches the CMU source wording, item order, response anchors and original numeric scoring', () => {
    expect(definition.source.url).toMatch(/cmu\.edu\/.+\/pss_10_simplified_chinese\.pdf$/)
    expect(definition.items.map(item => item.sortOrder)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(definition.items.every(item => item.required && !item.randomizeOptions)).toBe(true)
    expect(definition.display.randomizeItems).toBe(false)
    expect(definition.responseSets).toHaveLength(1)
    expect(definition.responseSets[0].options.map(({ value, score }) => [value, score]))
      .toEqual([[0, 0], [1, 1], [2, 2], [3, 3], [4, 4]])
    const wording = {
      instructions: instruction.text,
      items: definition.items.map(item => item.content),
      anchors: definition.responseSets[0].options.map(option => option.label),
    }
    // The digest matches independent raw-text and layout extractions from the pinned source PDF.
    expect(createHash('sha256').update(JSON.stringify(wording)).digest('hex'))
      .toBe('e1bb556324ecc210648c37d0547c3170706306e266ec88d5002a537ad0e5520e')
    expect(validateScaleInstrumentSource(source, { requireInstruction: true })).toEqual({ valid: true, issues: [] })
    expect(executable.goldenCases.map(fixture => fixture.expected.scores.raw_total)).toEqual([0, 40, 18, 20, null])
    expect(definition.scoring.itemRules.filter(rule => rule.transform.type === 'reverse').map(rule => rule.itemCode))
      .toEqual(['pss04', 'pss05', 'pss07', 'pss08'])
  })

  it('withholds incomplete raw totals and rejects invalid option values', () => {
    const output = scoreScale(definition, answers(Array(9).fill(2)))
    expect(output.quality).toEqual({ status: 'invalid', flags: ['missing_items', 'score_not_calculable'] })
    expect(output.scores[0]).toMatchObject({
      key: 'raw_total', value: null, range: { min: 0, max: 40 }, status: 'not_calculable', prorated: false,
    })
    for (const value of [-1, 5, 1.5]) {
      expect(() => scoreScale(definition, answers(Array(10).fill(value)))).toThrow(ScaleAnswerValidationError)
    }
  })

  it('loads the registered C/P/R, calculates trials and renders an illustrated descriptive result', () => {
    const { candidates, releases: declared } = loadDeclaredScaleAssets(instrumentsDirectory, [identity.instrumentKey])
    expect(declared).toEqual([])
    expect(candidates).toHaveLength(1)
    const triplet = candidates[0]
    expect(triplet.instrumentVersion).toBe('1.1.0')
    expect(triplet.parts.PARAMETERS.version).toBe('none-v1')
    expect(triplet.parts.REPORT.version).toBe('1.1.0-descriptive')
    expect(triplet.definition.referencePolicy).toEqual({ type: 'none' })
    expect(triplet.references).toEqual([])
    expect(triplet.definition.report.interpretations).toMatchObject([{ source: { type: 'score_only' }, bands: [] }])
    expect(triplet.definition.report.limitations.join(' ')).toContain('成年大学新生本人研究')
    assertDeclaredScaleArtwork(triplet, repoRoot)
    const trials = computeDeclaredStandardTrial(triplet)
    expect(trials.map(trial => trial.scores.scores[0].value)).toEqual([16, 20, 24])
    for (const trial of trials) {
      expect(trial.report?.artworkKey).toBe('pss10_zh_cn/1.1.0/1.1.0-descriptive')
      expect(trial.report?.blocks).toContainEqual(expect.objectContaining({
        type: 'METRIC', display: 'RAW', metricKey: 'raw_total', value: trial.scores.scores[0].value,
      }))
    }
    if (!triplet.template || !triplet.effectiveDisclosure?.audiences.teacher) throw new Error('Report contract missing')
    const teacher = renderDeclaredReport(triplet.template, [
      { metricKey: 'raw_total', value: 20, unit: 'points', status: 'INTERPRETABLE' },
    ], [], triplet.effectiveDisclosure.audiences.teacher)
    expect(teacher.artworkKey).toBeUndefined()
    expect(teacher.blocks).toEqual([])
  })

  it('preserves the earlier catalog version and keeps the executable research draft off all entries', () => {
    const evaluate = (ageMonths?: number, respondentType: 'SELF' | 'PARENT' = 'SELF') =>
      evaluateInstrumentEligibility(applicability, { respondentType, subject: { ageMonths }, availableContextKeys: [] })
    expect(source.catalog.population.minAge).toBe(18)
    expect(source.catalog.population).not.toHaveProperty('maxAge')
    expect(evaluate().outcome).toBe('INDETERMINATE')
    expect(evaluate(215).outcome).toBe('INELIGIBLE')
    expect(evaluate(216).outcome).toBe('ELIGIBLE')
    expect(evaluate(300).outcome).toBe('ELIGIBLE')
    expect(evaluate(220, 'PARENT').outcome).toBe('INELIGIBLE')

    const input = {
      locale: 'zh-CN',
      territory: 'CN',
      deploymentModes: ['STANDALONE', 'QUESTIONNAIRE', 'PUBLIC_QUESTIONNAIRE', 'COMPOSITE'] as const,
    }
    const historicalPreview = previewScaleInstrument({ ...historical.identity, ...input, deploymentModes: [...input.deploymentModes] })
    expect(historicalPreview.executable).toBeNull()
    expect(historicalPreview.report.candidateReportPlan?.limitations.join(' ')).toContain('cut-off')
    const newPreview = previewScaleInstrument({ ...identity, ...input, deploymentModes: [...input.deploymentModes] })
    expect(newPreview.sourceValidation.ok).toBe(true)
    expect(newPreview.executable?.releaseStatus).toBe('DRAFT')
    expect(newPreview.manualReview.rights?.status).toBe('unknown')
    expect(newPreview.allowActivation).toBe(false)
    expect(newPreview.blockers).toContain('EXECUTABLE_NOT_PUBLISHED')
    expect(releases).toEqual({ toolKey: identity.instrumentKey, readiness: 'NEEDS_LICENSE', releases: [] })
    expect(checkDeclaredScaleReleases(instrumentsDirectory, { toolKeys: [identity.instrumentKey], repoRoot })).toEqual([])
  })
})
