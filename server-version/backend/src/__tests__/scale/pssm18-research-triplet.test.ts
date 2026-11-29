import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { renderDeclaredReport } from '../../modules/measurement-content/report-renderer'
import { checkDeclaredScaleImport, checkDeclaredScaleReleases } from '../../modules/scale/declarative/check'
import { loadDeclaredScaleAssets } from '../../modules/scale/declarative/load'
import { SCALE_INSTRUMENT_REGISTRY } from '../../modules/scale/onboarding/instrument-registry'
import { previewScaleInstrument } from '../../modules/scale/onboarding/preview'
import { ScaleAnswerValidationError, scoreScale } from '../../modules/scale/scale-scoring'
import { computeDeclaredStandardTrial } from '../../modules/survey/standard-triplet.trial'

const toolKey = 'pssm18_cheung2003_zh_cn_research'
const contentVersion = '1.0.0'
const reportVersion = '1.0.0-student-illustrated'
const instrumentsRoot = resolve(__dirname, '../../modules/scale/instruments')
const positionCodes = Array.from({ length: 18 }, (_, index) => 'q' + String(index + 1).padStart(2, '0'))
const negative = new Set(['q03', 'q06', 'q09', 'q12', 'q16'])

const trial = () => loadDeclaredScaleAssets(instrumentsRoot, [toolKey]).candidates
  .find(candidate => candidate.parts.REPORT.version === reportVersion)!

describe('PSSM-18 project Simplified Chinese adaptation', () => {
  it('resolves the real content from the standard registry with 18 ordered positions and six defined choices', () => {
    const source = SCALE_INSTRUMENT_REGISTRY.getSource(toolKey, contentVersion)!
    const definition = source.executable!.definition
    expect(SCALE_INSTRUMENT_REGISTRY.getValidation(toolKey, contentVersion)).toMatchObject({ valid: true })
    expect(source.executable).toMatchObject({ releaseStatus: 'DRAFT', contentLocale: 'zh-CN' })
    expect(source.localization?.translationSource).toContain('563ecc79e86e0c09b998523943071f00d70d6befa555d527bea8c93df4c40046')
    expect(source.applicability?.subject?.grades).toEqual(['6'])
    expect(source.instruction).toMatchObject({ language: 'zh-CN' })
    expect(definition.items.map(item => item.itemCode)).toEqual(positionCodes)
    expect(new Set(definition.items.map(item => item.content)).size).toBe(18)
    expect(definition.items[3].content).toBe('学校里的同学会认真听取我的意见。')
    expect(definition.items[17].content).toBe('学校里的同学喜欢我本来的样子。')
    expect(definition.responseSets[0].options.map(choice => [choice.value, choice.label])).toEqual([
      [1, '1 完全不同意'], [2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6 完全同意'],
    ])
    expect(definition.scoring.itemRules.filter(rule => rule.transform.type === 'reverse').map(rule => rule.itemCode))
      .toEqual([...negative])
  })

  it('scores the complete project adaptation through its exact native C/P/R and suppresses missing scores', () => {
    const { definition } = trial()
    const answers = (valueFor: (code: string) => number) => positionCodes.map(itemCode => ({
      itemCode, responseValue: valueFor(itemCode),
    }))
    expect(scoreScale(definition, answers(code => negative.has(code) ? 6 : 1)).scores[0].value).toBe(1)
    expect(scoreScale(definition, answers(code => negative.has(code) ? 1 : 6)).scores[0].value).toBe(6)
    expect(scoreScale(definition, answers(() => 2)).scores[0].value).toBeCloseTo(51 / 18, 12)
    expect(scoreScale(definition, answers(() => 4).slice(1)).scores[0]).toMatchObject({
      value: null, status: 'not_calculable', prorated: false,
    })
    expect(() => scoreScale(definition, answers(() => 7))).toThrow(ScaleAnswerValidationError)
  })

  it('reads the native instantiated report and artwork without publishing or widening access', () => {
    const checked = checkDeclaredScaleImport(instrumentsRoot, toolKey, contentVersion, 'none-v1', reportVersion)
    expect(checked).toMatchObject({ itemCount: 18, referencePolicy: 'none', scores: ['school_belonging_mean'] })
    expect(checked.trials).toHaveLength(3)
    const triplet = trial()
    const examples = computeDeclaredStandardTrial(triplet)
    expect(examples.map(example => example.scores.scores[0].value)).toEqual([43 / 18, 59 / 18, 83 / 18])
    expect(examples[1].report?.artworkKey).toBe(checked.artwork)
    const facts = [{ metricKey: 'school_belonging_mean', value: 59 / 18, unit: 'mean', status: 'INTERPRETABLE' as const }]
    expect(triplet.effectiveDisclosure?.audiences.respondent).toMatchObject({ numericScores: true, rawAnswers: false, references: false })
    for (const audience of ['teacher', 'researcher'] as const) {
      const visibility = triplet.effectiveDisclosure?.audiences[audience]
      expect(visibility).toMatchObject({ numericScores: false })
      const rendered = renderDeclaredReport(triplet.template!, facts, [], visibility)
      expect(rendered.blocks).toEqual([])
      expect(rendered.artworkKey).toBeUndefined()
    }
    expect(checkDeclaredScaleReleases(instrumentsRoot, { toolKeys: [toolKey] })).toEqual([])
    const preview = previewScaleInstrument({ instrumentKey: toolKey, instrumentVersion: contentVersion, locale: 'zh-CN', territory: 'CN', deploymentModes: ['QUESTIONNAIRE'] })
    expect(preview.allowActivation).toBe(false)
    expect(preview.blockers).toContain('EXECUTABLE_NOT_PUBLISHED')
  })
})
