import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { renderDeclaredReport } from '../../modules/measurement-content/report-renderer'
import { checkDeclaredScaleImport, checkDeclaredScaleReleases } from '../../modules/scale/declarative/check'
import { loadDeclaredScaleAssets } from '../../modules/scale/declarative/load'
import { SCALE_INSTRUMENT_REGISTRY } from '../../modules/scale/onboarding/instrument-registry'
import { ScaleAnswerValidationError, scoreScale } from '../../modules/scale/scale-scoring'
import cfaiCrosswalk from '../../modules/scale/instruments/cfai33_mainland_zh_cn_research/1.0.0/item-translation-crosswalk.json'
import crsCrosswalk from '../../modules/scale/instruments/crs14_coparent_zh_cn_research/1.0.0/item-translation-crosswalk.json'

const root = resolve(__dirname, '../../modules/scale/instruments')
const c = '1.0.0'
const p = 'none-v1'
const studentReport = '1.0.0-student-illustrated'
const adultReport = '1.0.0-adult-illustrated'
const cfaiKey = 'cfai33_mainland_zh_cn_research'
const fatherKey = 'ippa25_father_zh_cn_research'
const motherKey = 'ippa25_mother_zh_cn_research'
const peerKey = 'ippa25_peer_zh_cn_research'
const crsKey = 'crs14_coparent_zh_cn_research'
const iriKey = 'iri28_davis_zh_cn_research'
const parentReverse = [3, 6, 8, 9, 10, 11, 14, 17, 18, 23]
const cfaiDirect = new Set([3, 12, 13, 16, 23, 29, 30, 31, 33])

const cases = [
  { key: cfaiKey, r: studentReport, count: 33, options: [1, 5], age: [120, 192],
    reverse: Array.from({ length: 33 }, (_, index) => index + 1).filter(n => !cfaiDirect.has(n)),
    lower: [33, 12, 9, 6, 3, 3], upper: [165, 60, 45, 30, 15, 15], mixed: [108, 44, 30, 13, 12, 9], missing: [0, 1] },
  { key: fatherKey, r: studentReport, count: 25, options: [1, 5], age: [144, 228], reverse: parentReverse,
    lower: [25], upper: [125], mixed: [64], missing: [0] },
  { key: motherKey, r: studentReport, count: 25, options: [1, 5], age: [144, 228], reverse: parentReverse,
    lower: [25], upper: [125], mixed: [64], missing: [0] },
  { key: peerKey, r: studentReport, count: 25, options: [1, 5], age: [144, 228], reverse: [4, 5, 9, 10, 11, 18, 22, 23],
    lower: [25], upper: [125], mixed: [66], missing: [0] },
  { key: crsKey, r: adultReport, count: 14, options: [0, 6], age: [216, undefined], reverse: [4, 6, 7, 8, 9, 13, 14],
    lower: [0], upper: [6], mixed: [48 / 14], missing: [0] },
  { key: iriKey, r: adultReport, count: 28, options: [0, 4], age: [216, undefined], reverse: [3, 4, 7, 12, 13, 14, 15, 18, 19],
    lower: [0, 0, 0, 0], upper: [28, 28, 28, 28], mixed: [7, 13, 12, 12], missing: [2] },
] as const

function realTriplet(key: string, report: string) {
  const entry = loadDeclaredScaleAssets(root, [key]).candidates.find(candidate => candidate.parts.REPORT.version === report)
  if (!entry?.template) throw new Error(`No declared template for ${key}`)
  return { ...entry, template: entry.template }
}

describe('Step 3 family relationships, coparenting and empathy Chinese self-report imports', () => {
  it.each(cases)('runs the native exact $key drafts and exercises complete, incomplete and invalid responses', fixture => {
    const { key, r, count, options: [min, max], reverse, mixed, lower, upper, missing, age: [minAge, maxAge] } = fixture
    const verified = checkDeclaredScaleImport(root, key, c, p, r, { chinese: true })
    expect(verified).toMatchObject({
      itemCount: count, referencePolicy: 'none',
      language: { contentLocale: 'zh-CN', instructionLocale: 'zh-CN', reportLocale: 'zh-CN' },
      audiences: ['respondent', 'subject'],
    })
    expect(verified.trials).toHaveLength(3)
    expect(checkDeclaredScaleReleases(root, { toolKeys: [key] })).toEqual([])
    const source = SCALE_INSTRUMENT_REGISTRY.getSource(key, c)
    expect(source?.executable?.releaseStatus).toBe('DRAFT')
    expect(source?.applicability).toMatchObject({
      respondentTypes: ['SELF'],
      subject: { ageMonths: { minInclusive: minAge, ...(maxAge === undefined ? {} : { maxExclusive: maxAge }) } },
    })
    const definitionAndReport = realTriplet(key, r)
    const { definition, template, effectiveDisclosure } = definitionAndReport
    expect(definition.items.map(item => item.sortOrder)).toEqual(Array.from({ length: count }, (_, i) => i + 1))
    expect(definition.report.audienceContract?.respondent).toBe(r === studentReport ? 'STUDENT_SELF' : 'ADULT_SELF')
    expect(definition.scoring.itemRules.flatMap((rule, i) => rule.transform.type === 'reverse' ? [i + 1] : [])).toEqual(reverse)
    const reversed = new Set<number>(reverse)
    const answers = (valueAt: (position: number) => number) => definition.items.map((item, i) => ({
      itemCode: item.itemCode, responseValue: valueAt(i + 1),
    }))
    expect(scoreScale(definition, answers(i => reversed.has(i) ? max : min)).scores.map(result => result.value)).toEqual(lower)
    expect(scoreScale(definition, answers(i => reversed.has(i) ? min : max)).scores.map(result => result.value)).toEqual(upper)
    const result = scoreScale(definition, answers(i => min + (i + Math.floor(i / 4)) % (max - min + 1)))
    expect(result.scores.map(score => score.value)).toEqual(mixed)
    const incomplete = scoreScale(definition, answers(() => min).slice(1))
    expect(incomplete.scores.flatMap((score, i) => score.value === null ? [i] : [])).toEqual(missing)
    expect(incomplete.scores.every(score => !score.prorated)).toBe(true)
    expect(() => scoreScale(definition, answers(() => max + 1))).toThrow(ScaleAnswerValidationError)

    const facts = result.scores.map(score => ({
      metricKey: score.key, value: score.value, status: 'INTERPRETABLE' as const, unit: 'points',
    }))
    const selfAccess = effectiveDisclosure?.audiences.respondent
    expect(selfAccess).toMatchObject({ numericScores: true, references: false, rawAnswers: false, itemScores: false })
    const report = renderDeclaredReport(template, facts, [], selfAccess)
    expect(report.artworkKey).toBe(verified.artwork)
    expect(report.blocks.filter(block => block.type === 'METRIC')).toHaveLength(mixed.length)
    expect(report.blocks).toContainEqual(expect.objectContaining({ type: 'METRIC', value: mixed[0] }))
    expect(report.limitations.length).toBeGreaterThanOrEqual(2)
    expect(JSON.stringify(report)).not.toMatch(/[≥＞]\s*\d+|阈值|界值/)
    for (const audience of ['teacher', 'researcher'] as const) {
      const access = effectiveDisclosure?.audiences[audience]
      expect(access).toMatchObject({ numericScores: false, references: false, rawAnswers: false, itemScores: false })
      const hidden = renderDeclaredReport(template, facts, [], access)
      expect(hidden.artworkKey).toBeUndefined()
      expect(hidden.blocks).toEqual([])
    }
  })

  it('uses the same CFAI item direction for the score and improvement-oriented parent-control/conflict text', () => {
    const { definition } = realTriplet(cfaiKey, studentReport)
    expect(cfaiCrosswalk.positions[7]).toMatchObject({ itemCode: 'q08', zhCN: expect.stringContaining('家庭活动') })
    expect(cfaiCrosswalk.positions[8]).toMatchObject({ itemCode: 'q09', zhCN: expect.stringContaining('关系很紧密') })
    expect(definition.responseSets[0].options.map(option => option.label)).toEqual([
      '很相似', '比较相似', '说不上相似或不相似', '比较不相似', '很不相似',
    ])
    expect(definition.report.interpretations.find(item => item.scoreKey === 'conflict')?.summary).toContain('不和较少')
    expect(definition.report.interpretations.find(item => item.scoreKey === 'parental_control')?.summary).toContain('较少感到受到')
  })

  it('keeps the three IPPA target forms separate, retaining and reversing peer item 9', () => {
    const father = realTriplet(fatherKey, studentReport).definition
    const mother = realTriplet(motherKey, studentReport).definition
    const peer = realTriplet(peerKey, studentReport).definition
    expect(father.items[0].content).toMatch(/爸爸/)
    expect(mother.items[0].content).toMatch(/妈妈/)
    expect(peer.items[8]).toMatchObject({ content: expect.stringContaining('更常和朋友们保持联系'), itemCode: 'q09' })
    expect(peer.scoring.itemRules[8]).toMatchObject({ transform: { type: 'reverse' } })
    const instruction = SCALE_INSTRUMENT_REGISTRY.getSource(peerKey, c)?.instruction?.text
    expect(instruction).toContain('不限同班同学')
    expect(inspectScoreKeys([father, mother, peer])).toEqual([['attachment_total'], ['attachment_total'], ['attachment_total']])
  })

  it('uses the short CRS original item selection with different agreement and conflict-frequency anchors', () => {
    const { definition } = realTriplet(crsKey, adultReport)
    expect(crsCrosswalk.positions.map(item => Number(item.sourcePosition))).toEqual([1, 2, 4, 5, 6, 9, 16, 20, 22, 24, 25, 27, 33, 34])
    expect(definition.items.map(item => item.responseSetKey)).toEqual([...Array(12).fill('agreement'), 'frequency', 'frequency'])
    expect(definition.responseSets[0].options.map(option => option.label)).toEqual([
      '完全不符合我们的情况', '1', '有一点符合', '3', '比较符合', '5', '非常符合我们的情况',
    ])
    expect(definition.responseSets[1].options.map(option => option.label)).toEqual([
      '从不', '1', '有时（一周一两次）', '3', '经常（每天一次）', '5', '非常经常（每天好几次）',
    ])
    expect(definition.scoring.scores[0].source).toMatchObject({ type: 'items', aggregation: 'mean' })
  })

  it('reports four distinct IRI subscales from the author item positions with no total', () => {
    const { definition } = realTriplet(iriKey, adultReport)
    expect(definition.responseSets[0].options.map(option => option.label)).toEqual(['A 不太能描述我', 'B', 'C', 'D', 'E 非常能描述我'])
    const subscaleByPosition = [3, 8, 11, 15, 21, 25, 28]
    expect(definition.scoring.scores.map(score => [score.key, score.type])).toEqual([
      ['perspective_taking', 'dimension'], ['empathic_concern', 'dimension'], ['fantasy', 'dimension'], ['personal_distress', 'dimension'],
    ])
    expect(definition.scoring.scores.map(score => score.source.type === 'items'
      ? score.source.items.map(item => Number(item.itemCode.slice(1))) : [])).toEqual([
      subscaleByPosition, [2, 4, 9, 14, 18, 20, 22], [1, 5, 7, 12, 16, 23, 26], [6, 10, 13, 17, 19, 24, 27],
    ])
    expect(definition.report.primaryScoreKeys).toEqual(['perspective_taking', 'empathic_concern', 'fantasy', 'personal_distress'])
  })
})

function inspectScoreKeys(forms: Array<ReturnType<typeof realTriplet>['definition']>) {
  return forms.map(form => form.scoring.scores.map(score => score.key))
}
