import { describe, expect, it } from 'vitest'
import { cognitiveTaxonomyDomains, cognitiveSuitePurposes, getCognitiveConstruct } from '../../modules/cognitive/library/taxonomy'
import { catalogTaxonomyIssues } from '../../modules/cognitive/onboarding/taxonomy'

describe('cognitive catalog classification', () => {
  it('publishes all approved domains, constructs and suite purposes including empty classes', () => {
    const domainKeys = cognitiveTaxonomyDomains.map(domain => domain.key)
    expect(domainKeys).toHaveLength(16)
    expect(new Set(domainKeys).size).toBe(16)
    const constructs = cognitiveTaxonomyDomains.flatMap(domain => {
      for (const item of domain.constructs) {
        expect(item.key.split('.')[0]).toBe(domain.key)
        expect(item.description.trim()).not.toBe('')
        expect(getCognitiveConstruct(item.key)).toBe(item)
      }
      return domain.constructs
    })
    expect(constructs).toHaveLength(94)
    expect(new Set(constructs.map(item => item.key)).size).toBe(94)
    expect(new Set(cognitiveSuitePurposes.map(purpose => purpose.key)).size).toBe(4)
    expect(constructs.filter(item => item.aliases.includes('反应抑制')).map(item => item.key)).toEqual(['07.01', '07.02'])
  })

  it('checks each mapping against the declared construct and the exact scoring version', () => {
    const item = { label: '测试任务', primary: '07.01', secondary: [], aliases: [], rationale: '以优势反应错误为主要指标。', metrics: ['errors'] }
    expect(catalogTaxonomyIssues(item, { errors: {} })).toEqual([])
    expect(catalogTaxonomyIssues(item, {}).map(issue => issue.field)).toEqual(['taxonomy.metrics'])
    expect(catalogTaxonomyIssues(undefined, {}).map(issue => issue.field)).toEqual(['taxonomy'])
    expect(catalogTaxonomyIssues({ ...item, primary: 'unknown', secondary: ['07.02', '07.02'] }, { errors: {} })
      .map(issue => issue.field)).toEqual(['taxonomy.primary', 'taxonomy.secondary'])
  })
})
