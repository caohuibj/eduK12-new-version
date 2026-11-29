import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { getScaleInstrumentSource } from '../../modules/scale/onboarding/instrument-registry'
import { validateScaleInstrumentSource } from '../../modules/scale/onboarding/validate-instrument'
import { loadDeclaredScaleAssets } from '../../modules/scale/declarative/load'
import { registerScaleCustomScorer, scoreScale, unregisterScaleCustomScorer } from '../../modules/scale/scale-scoring'

const root = fileURLToPath(new URL('../../modules/scale/instruments', import.meta.url))
const keys = {
  student: 'sdq_s11_17_zh_hant',
  teacher: 'sdq_teacher_core25_zh_cn_age4_10',
  paperStudent: 'sdq_s11_17_zh_cn_paper_scores',
  paperTeacher: 'sdq_t4_17_zh_cn_paper_scores_age4_10',
  spane: 'spane12_zh_cn_research',
  erq: 'erq_ca10_zh_cn_research',
}

function source(key: string) {
  const version = key === keys.spane ? '1.1.0' : '1.0.0'
  return getScaleInstrumentSource(key, version)!
}

const definition = (key: string) => source(key).executable!.definition
const baseline = (key: string) => Object.fromEntries(source(key).executable!.goldenCases[0].answers.map(answer => [answer.itemCode, String(answer.responseValue)]))
const results = (key: string, answers: Record<string, string>) =>
  Object.fromEntries(scoreScale(definition(key), answers).scores.map(score => [score.key, score.value]))

describe('SDQ, SPANE and ERQ Chinese drafts', () => {
  it('loads each real Chinese candidate, bound report and golden cases without a publication', () => {
    for (const key of Object.values(keys)) {
      const instrument = source(key)
      expect(validateScaleInstrumentSource(instrument)).toEqual({ valid: true, issues: [] })
      expect(instrument.executable?.releaseStatus).toBe('DRAFT')
      const { candidates, releases } = loadDeclaredScaleAssets(root, [key])
      const candidate = candidates.find(entry => entry.template?.artworkKey?.startsWith(key + '/'))!
      const locale = key === keys.student ? 'zh-Hant' : 'zh-CN'
      expect(candidate.definition.report.audienceContract?.locale).toBe(locale)
      expect(candidate.definition.versionAxes?.locale).toBe(locale)
      expect(candidate.parts.PARAMETERS.version).toBe('none-v1')
      expect(releases).toEqual([])
    }
  })

  it('preserves the five reverse-keyed positions in both authorized SDQ forms', () => {
    for (const key of [keys.student, keys.teacher]) {
      const core = definition(key).items.slice(0, 25)
      const zero = Object.fromEntries(core.map(item => [item.itemCode, '0']))
      expect(definition(key).scoring.itemRules.filter(r => r.transform.type === 'reverse').map(r => r.itemCode))
        .toEqual(['SDQ-07', 'SDQ-11', 'SDQ-14', 'SDQ-21', 'SDQ-25'])
      const scores = results(key, zero)
      expect(scores).toMatchObject({ emotional: 0, conduct: 2, hyperactivity: 4, peer: 4, prosocial: 0, total_difficulties: 10 })
      expect(results(key, { ...zero, 'SDQ-01': '2' })).toMatchObject({ prosocial: 2, total_difficulties: 10 })
      delete zero['SDQ-03']
      expect(results(key, zero)).toMatchObject({ emotional: null, conduct: 2, total_difficulties: null })
    }
    expect(definition(keys.teacher).items).toHaveLength(25)
    expect(definition(keys.teacher).scoring.scores.some(s => s.key === 'impact')).toBe(false)
    expect(definition(keys.student).items).toHaveLength(33)
  })

  it('handles structural skips, missing impact items and unscored supplemental answers distinctly', () => {
    const d = definition(keys.student)
    const core = Object.fromEntries(d.items.slice(0, 25).map(item => [item.itemCode, '1']))
    const skipped = scoreScale(d, { ...core, SDQS_overall: '0' })
    expect(skipped.scores.find(s => s.key === 'impact')).toMatchObject({ value: 0, answeredItems: [] })
    expect(skipped.quality.status).toBe('interpretable')
    expect(results(keys.student, core).impact).toBeNull()
    expect(results(keys.student, { ...core, SDQS_overall: '1' }).impact).toBeNull()
    const answered = { ...baseline(keys.student), SDQS_overall: '1' }
    expect(results(keys.student, answered).impact).toBe(5)
    const changed = scoreScale(d, { ...answered, SDQS_duration: '0', SDQS_burden: '3' })
    expect(changed.scores).toEqual(scoreScale(d, answered).scores)
    expect(changed.itemScores.map(row => row.itemCode)).not.toContain('SDQS_duration')
    expect(changed.itemScores.map(row => row.itemCode)).not.toContain('SDQS_burden')
    expect(results(keys.student, { ...answered, SDQS_home: '1' }).impact).toBe(4)
    delete answered.SDQS_distress
    expect(results(keys.student, answered).impact).toBeNull()
  })

  it('keeps other custom scorers and scored sources from using unscored answers', () => {
    const key = 'test.unreviewed.sdq'
    let wasCalled = false
    registerScaleCustomScorer(key, () => { wasCalled = true; return { scores: [] } })
    try {
      const d = structuredClone(definition(keys.student))
      d.scoring.scorerKey = key
      expect(() => scoreScale(d, {})).toThrow('不计分附加题不能纳入计分')
      expect(wasCalled).toBe(false)
    } finally { unregisterScaleCustomScorer(key) }
    const d = structuredClone(definition(keys.student))
    const impact = d.scoring.scores.find(s => s.key === 'impact')!
    if (impact.source.type !== 'items') throw new Error('Expected item-based impact')
    impact.source.items.push({ itemCode: 'SDQS_burden', weight: 1 })
    expect(() => scoreScale(d, {})).toThrow('不计分附加题不能纳入计分')
  })

  it('reads recorded SDQ scores, checks obvious transcription errors and preserves missing values', () => {
    for (const key of [keys.paperStudent, keys.paperTeacher]) {
      const values = baseline(key)
      expect(results(key, values).total_difficulties).toBe(10)
      expect(results(key, { ...values, PAPER_TOTAL_DIFFICULTIES: '15' })).toMatchObject({ total_difficulties: null, prosocial: 7 })
      expect(() => results(key, { ...values, PAPER_CONDUCT: '11' })).toThrow()
      delete values.PAPER_TOTAL_DIFFICULTIES
      expect(results(key, values).total_difficulties).toBeNull()
    }
    expect(definition(keys.paperStudent).items).toHaveLength(6)
    expect(definition(keys.paperTeacher).items).toHaveLength(7)
    expect(() => results(keys.paperTeacher, { PAPER_IMPACT: '7' })).toThrow()
    expect(results(keys.paperTeacher, {}).impact).toBeNull()
  })

  it('keeps both youth ERQ sums and adult SPANE balance on their published scales', () => {
    const erq = baseline(keys.erq)
    expect(results(keys.erq, erq)).toEqual({ reappraisal: 6, suppression: 4 })
    delete erq.ERQCA_01
    expect(results(keys.erq, erq)).toEqual({ reappraisal: null, suppression: 4 })
    const answers = Object.fromEntries(definition(keys.spane).items.map(item => [item.itemCode, '1']))
    answers.SPANE12_01 = '5'
    expect(results(keys.spane, answers)).toEqual({ spane_p: 10, spane_n: 6, spane_b: 4 })
    delete answers.SPANE12_03
    expect(results(keys.spane, answers)).toEqual({ spane_p: null, spane_n: 6, spane_b: null })
  })
})
