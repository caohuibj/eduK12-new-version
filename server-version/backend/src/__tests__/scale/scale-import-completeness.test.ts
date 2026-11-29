import {resolve} from 'node:path'
import {describe, expect, it} from 'vitest'
import {loadDeclaredScaleAssets} from '../../modules/scale/declarative/load'
import {checkChineseResearchEdition, checkDeclaredScaleImport} from '../../modules/scale/declarative/check'

const root = resolve(__dirname, '../../modules/scale/instruments')

describe('evidence for an exact scale import', () => {
  it('runs the illustrated WHO-5 student edition', () => {
    const result = checkDeclaredScaleImport(root, 'who5', '1.0.0', '1.1.0-who2024', '1.1.0-student')
    expect(result).toMatchObject({itemCount: 5, scores: ['raw_total', 'percentage'], artwork: 'who5/1.0.0/1.1.0-student'})
    expect(result.audiences.sort()).toEqual(['respondent', 'subject'])
    expect(result.trials).toHaveLength(3)
  })

  it.each([
    ['mspss12_zh_cn_research', '1.0.0', '1.0.0-student', 12],
    ['pssm18_cheung2003_zh_cn_research', '1.0.0', '1.0.0-student-illustrated', 18],
    ['srq_a32_zh_cn_research', '1.0.0', '1.0.0-zh-cn-descriptive', 32],
    ['pss10_zh_cn', '1.1.0', '1.1.0-descriptive', 10],
  ] as const)('checks the Chinese research edition %s independently of licensing', (key, content, report, itemCount) => {
    const result = checkDeclaredScaleImport(root, key, content, 'none-v1', report, {chinese: true})
    expect(result).toMatchObject({itemCount, language: {contentLocale: 'zh-CN', instructionLocale: 'zh-CN', reportLocale: 'zh-CN'}})
  })

  it('detects English wording in a questionnaire labeled Chinese', () => {
    const {candidates} = loadDeclaredScaleAssets(root, ['pss10_zh_cn'])
    const candidate = structuredClone(candidates.find(item => item.instrumentVersion === '1.1.0')!)
    const item = candidate.definition.items[0]
    item.content = 'Answer this question'
    expect(() => checkChineseResearchEdition(candidate)).toThrow(item.itemCode)
    item.content = '请阅读这个问题。'
    candidate.definition.responseSets[0].options[0].label = 'Never'
    expect(() => checkChineseResearchEdition(candidate)).toThrow(candidate.definition.responseSets[0].key)
  })

  it('rejects a catalog-only tool and a mismatched parameter version', () => {
    expect(() => checkDeclaredScaleImport(root, 'pss10_zh_cn', '1.0.0', 'none-v1', 'none-v1')).toThrow('缺少可执行')
    expect(() => checkDeclaredScaleImport(root, 'who5', '1.0.0', '1.1.0-other', '1.1.0-student')).toThrow('缺少可执行')
  })
})
