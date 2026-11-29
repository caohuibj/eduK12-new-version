import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { getScaleInstrumentSource } from '../../modules/scale/onboarding/instrument-registry'
import { validateScaleInstrumentSource } from '../../modules/scale/onboarding/validate-instrument'
import { checkDeclaredScaleImport } from '../../modules/scale/declarative/check'
import { scoreScale } from '../../modules/scale/scale-scoring'

const root = fileURLToPath(new URL('../../modules/scale/instruments', import.meta.url))
const paperKey = 'sdq_s11_17_zh_cn_extended_paper_scores'
const paper = getScaleInstrumentSource(paperKey, '1.0.0')!.executable!
const scorePaper = (answers: Record<string, string>) => scoreScale(paper.definition, answers)
const paperBaseline = Object.fromEntries(paper.goldenCases[0].answers.map(a => [a.itemCode, String(a.responseValue)]))
const value = (answers: Record<string, string>, key: string) => scorePaper(answers).scores.find(score => score.key === key)?.value

describe('Mainland wording research candidates', () => {
  for (const [key, previous, revised, size] of [
    ['swls5_zh_cn_research', '1.0.0', '1.1.0', 5],
    ['gse_zh_cn', '1.1.0', '1.2.0', 10],
  ] as const) {
    it(`preserves the historic form and raw score for every revised item of ${key}`, () => {
      const original = getScaleInstrumentSource(key, previous)!.executable!
      const source = getScaleInstrumentSource(key, revised)!
      const current = source.executable!
      expect(validateScaleInstrumentSource(source)).toEqual({ valid: true, issues: [] })
      expect(source.localization?.adaptationMethod).toBe('CULTURAL_ADAPTATION')
      expect(current.releaseStatus).toBe('DRAFT')
      const old = original.definition
      const now = current.definition
      expect(now.items).toHaveLength(size)
      expect(now.items.map(i => i.itemCode)).toEqual(old.items.map(i => i.itemCode))
      expect(now.items.every((i, index) => i.content !== old.items[index].content)).toBe(true)
      expect(now.responseSets[0].options.map(i => [i.value, i.score])).toEqual(old.responseSets[0].options.map(i => [i.value, i.score]))
      expect(now.responseSets[0].options.map(i => i.label)).not.toEqual(old.responseSets[0].options.map(i => i.label))
      const opts = now.responseSets[0].options
      const answers = Object.fromEntries(now.items.map(i => [i.itemCode, opts[0].value]))
      for (const item of now.items) {
        const changed = { ...answers, [item.itemCode]: opts[opts.length - 1].value }
        expect(scoreScale(now, changed).scores).toEqual(scoreScale(old, changed).scores)
      }
      const check = checkDeclaredScaleImport(root, key, revised, 'none-v1', `${revised}-mainland-research`, { chinese: true })
      expect(check.trials).toHaveLength(3)
    })
  }

  it('qualifies the extended signed-paper student result separately from the authorized Traditional questionnaire', () => {
    const check = checkDeclaredScaleImport(root, paperKey, '1.0.0', 'none-v1', '1.0.0-zh-cn-descriptive', { chinese: true })
    expect(check.itemCount).toBe(10)
    expect(check.scores).toHaveLength(7)
    expect(paper.releaseStatus).toBe('DRAFT')
    expect(getScaleInstrumentSource('sdq_s11_17_zh_hant', '1.0.0')!.executable!.definition.items).toHaveLength(33)
    expect(getScaleInstrumentSource('sdq_s11_17_zh_cn_paper_scores', '1.0.0')!.executable!.definition.items).toHaveLength(6)
    expect(paper.definition.items.every(i => i.itemCode.startsWith('PAPER_'))).toBe(true)
    expect(validateScaleInstrumentSource(getScaleInstrumentSource(paperKey, '1.0.0')!)).toEqual({ valid: true, issues: [] })
  })

  it('requires a documented gate and keeps unscored contexts outside impact', () => {
    const { PAPER_IMPACT: _impact, PAPER_GATE: _gate, ...core } = paperBaseline
    expect(value(core, 'impact')).toBeNull()
    expect(value({ ...core, PAPER_IMPACT: '4' }, 'impact')).toBeNull()
    expect(value({ ...core, PAPER_GATE: '0' }, 'impact')).toBe(0)
    expect(value({ ...core, PAPER_GATE: '0', PAPER_IMPACT: '0' }, 'impact')).toBe(0)
    expect(value({ ...core, PAPER_GATE: '0', PAPER_IMPACT: '4' }, 'impact')).toBeNull()
    for (const gate of ['1', '2', '3']) {
      expect(value({ ...core, PAPER_GATE: gate }, 'impact')).toBeNull()
      expect(value({ ...core, PAPER_GATE: gate, PAPER_IMPACT: '4' }, 'impact')).toBe(4)
    }
    const result = scorePaper(paperBaseline)
    expect(scorePaper({ ...paperBaseline, PAPER_DURATION: '3', PAPER_BURDEN: '3' }).scores).toEqual(result.scores)
    expect(result.itemScores.every(i => !['PAPER_DURATION', 'PAPER_BURDEN'].includes(i.itemCode))).toBe(true)
    expect(value({ ...paperBaseline, PAPER_TOTAL_DIFFICULTIES: '30' }, 'total_difficulties')).toBeNull()
    expect(value({ ...paperBaseline, PAPER_TOTAL_DIFFICULTIES: '30' }, 'impact')).toBe(4)
  })
})
