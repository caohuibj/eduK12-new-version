import { describe, expect, it } from 'vitest'
import assignmentFixture from '../../../../backend/src/modules/survey/scale-catalog-assignments.json'
import {
  createUnclassifiedScaleCatalogRecord,
  filterScaleCatalog,
  getScaleCatalogCoverage,
  getScaleCatalogLeaf,
  getScaleCatalogLocale,
  scaleCatalogRecordId,
  readScaleCatalogRecords,
  SCALE_CATALOG_TAXONOMY,
} from './catalog'

const fixture = { ...assignmentFixture, reviewWorkbookUrl: null }
const catalogRecords = readScaleCatalogRecords(fixture)
const findRecord = (key: string, version: string) => catalogRecords.find(record => record.key === key && record.version === version)

describe('standard scale catalog classification', () => {
  it('registers each reviewed version at exactly one valid primary path', () => {
    expect(catalogRecords).toHaveLength(assignmentFixture.assignments.length)
    expect(new Set(catalogRecords.map(record => scaleCatalogRecordId(record.key, record.version))).size).toBe(catalogRecords.length)
    expect(SCALE_CATALOG_TAXONOMY).toHaveLength(18)
    expect(SCALE_CATALOG_TAXONOMY.flatMap(group => group.children)).toHaveLength(178)

    for (const record of catalogRecords) {
      expect(getScaleCatalogLeaf(record.leafId)?.group.id).toBe(record.groupId)
      expect(record.relatedLeafIds).not.toContain(record.leafId)
      expect(record.relatedLeafIds.every(related => Boolean(getScaleCatalogLeaf(related)))).toBe(true)
      const source = assignmentFixture.assignments.find(row => row.key === record.key && row.version === record.version)!
      expect(record.sourceUrl).toBe(source.sourceUrl ?? `https://github.com/caohuibj/eduK12-new-version/blob/${fixture.sourceRevision}/${source.sourcePath}`)
      expect(record.registerUrl).toBeUndefined()
      expect(record.taxonomyReviewUrl).toBeUndefined()
    }
  })

  it('links to the exact rows of both review tabs when the runtime workbook is configured', () => {
    const reviewWorkbookUrl = 'https://docs.google.com/spreadsheets/d/synthetic_scale_workbook_id/edit'
    const row = fixture.assignments[0]
    const [record] = readScaleCatalogRecords({ ...fixture, reviewWorkbookUrl, assignments: [row] })

    expect(record.registerUrl).toBe(reviewWorkbookUrl + '#gid=' + fixture.registerSheetId + '&range=' + row.registerRange)
    expect(record.taxonomyReviewUrl).toBe(reviewWorkbookUrl + '#gid=' + fixture.taxonomyReviewSheetId + '&range=' + row.taxonomyReviewRange)
    expect(catalogRecords[0].registerUrl).toBeUndefined()
  })

  it('finds the four first-wave candidates by their reviewed categories and aliases', () => {
    const configured = readScaleCatalogRecords({...fixture, reviewWorkbookUrl: 'https://docs.google.com/spreadsheets/d/test/edit'})
    for (const [query, leafId, key] of [
      ['MSPSS-12', 'social.sup', 'mspss12_en'],
      ['PSSM-18', 'school.bel', 'pssm18_shanghai2004_zh_cn'],
      ['SRQ-A', 'learn.mot', 'srq_a32_en'],
      ['PSS-10', 'emotion.stress', 'pss10_zh_cn'],
    ]) {
      const row = filterScaleCatalog(configured, {query, leafId}).find(record => record.key === key)
      expect(row).toMatchObject({sourceKind: 'CATALOG_ONLY', contentLocale: null})
      expect(row?.sourceUrl).toMatch(/^https:\/\//)
      if (key !== 'pss10_zh_cn') expect(row?.registerUrl).toBeUndefined()
    }
  })

  it('locates the Chinese first-wave research editions by alias, content and language', () => {
    for (const [query, leafId, key, version] of [
      ['MSPSS-12', 'social.sup', 'mspss12_zh_cn_research', '1.0.0'],
      ['PSSM-18', 'school.bel', 'pssm18_cheung2003_zh_cn_research', '1.0.0'],
      ['SRQ-A', 'learn.mot', 'srq_a32_zh_cn_research', '1.0.0'],
      ['PSS-10', 'emotion.stress', 'pss10_zh_cn', '1.1.0'],
    ]) {
      const found = filterScaleCatalog(catalogRecords, {query, leafId, locale: ['zh-Hans']})
      expect(found.find(row => row.key === key && row.version === version)).toMatchObject({
        sourceKind: 'EXECUTABLE', contentLocale: 'zh-CN',
      })
    }
  })

  it('finds the second-wave editions by language, reporter and administration method', () => {
    const selected = (query: string, leafId: string, locale: string, respondent: string) =>
      filterScaleCatalog(catalogRecords, { query, leafId, locale: [locale], respondent: [respondent] })
        .filter(record => record.sourceKind === 'EXECUTABLE').map(record => record.key)

    expect(selected('SDQ', 'mh.beh', 'zh-Hant', '本人自评')).toContain('sdq_s11_17_zh_hant')
    expect(selected('SDQ', 'mh.beh', 'zh-Hans', '教师代评')).toContain('sdq_teacher_core25_zh_cn_age4_10')
    expect(selected('SDQ', 'mh.beh', 'zh-Hans', '研究人员录入')).toEqual([
      'sdq_s11_17_zh_cn_extended_paper_scores', 'sdq_s11_17_zh_cn_paper_scores', 'sdq_t4_17_zh_cn_paper_scores_age4_10',
    ])
    expect(selected('TEXI', 'cog.ef', 'zh-Hans', '家长代评')).toContain('texi_parent_zh_cn_research')
    expect(selected('TEXI', 'cog.ef', 'zh-Hans', '本人自评')).toContain('texi_self_zh_cn_research')
    expect(selected('TEXI', 'cog.ef', 'zh-Hans', '教师代评')).toContain('texi_teacher_zh_cn_research')
    expect(filterScaleCatalog(catalogRecords, { query: 'CTAS-2', population: ['小学'] })
      .some(record => record.key === 'ctas2_cognitive_zh_cn_research')).toBe(false)
  })

  it('separates a peer attachment edition from parent attachment and already-scored records', () => {
    const matches = (query: string, leafId: string, respondent: string) =>
      filterScaleCatalog(catalogRecords, { query, leafId, respondent: [respondent], locale: ['zh-Hans'] })
        .filter(row => row.sourceKind === 'EXECUTABLE').map(row => row.key)
    expect(matches('IPPA', 'school.peer', '本人自评')).toEqual(['ippa25_peer_zh_cn_research'])
    expect(matches('IPPA', 'family.rel', '本人自评')).toEqual(['ippa25_father_zh_cn_research', 'ippa25_mother_zh_cn_research'])
    expect(matches('CSHQ-CH-R', 'health.sleep', '研究人员录入')).toContain('cshq_ch_r2025_caregiver_zh_cn_paper_scores')
    expect(matches('ARI-P', 'emotion.anger', '家长代评')).toEqual(['ari7_parent_zh_cn'])
  })

  it('keeps each response independent and handles documents from a different catalog version', () => {
    const original = assignmentFixture.assignments[0]
    const newer = { ...original, leafId: 'future.leaf', relatedLeafIds: ['future.related', 'cog.wm'], title: '新一轮备案' }
    const changed = readScaleCatalogRecords({ ...fixture, assignments: [newer] })

    expect(changed[0]).toMatchObject({ title: newer.title, groupId: null, leafId: null, relatedLeafIds: ['cog.wm'] })
    expect(catalogRecords[0].title).toBe(original.title)
    expect(() => readScaleCatalogRecords({ ...fixture, schemaVersion: 2 })).toThrow('无法读取此版本的量表备案目录')
  })

  it('keeps content versions exact and lets new versions appear unclassified', () => {
    const registered = findRecord('who5', '1.0.0')!
    const newVersion = createUnclassifiedScaleCatalogRecord('who5', '2.0.0', registered.title)

    expect(findRecord('who5', '2.0.0')).toBeUndefined()
    expect(filterScaleCatalog([registered, newVersion], { query: 'WHO-5' })).toHaveLength(2)
    expect(filterScaleCatalog([registered, newVersion], { unclassified: true, locale: ['und'] })).toEqual([newVersion])
    expect(filterScaleCatalog([registered, newVersion], { groupId: 'mh' })).toEqual([registered])
  })

  it('uses the actual content language before the catalog target language', () => {
    const english = findRecord('sdq_teacher_zh_cn', '1.0.0')!
    const chineseTarget = findRecord('phq9_zh_cn_research', '1.0.0')!
    const records = [english, chineseTarget]

    expect(english.contentLocale).toBe('en')
    expect(chineseTarget.contentLocale).toBeNull()
    expect(chineseTarget.targetLocale).toBe('zh-CN')
    expect(chineseTarget.sourceKind).toBe('CATALOG_ONLY')
    expect(getScaleCatalogLocale(chineseTarget)).toBe('zh-Hans')
    expect(filterScaleCatalog(records, { locale: ['en'] })).toEqual([english])
    expect(filterScaleCatalog(records, { locale: ['zh-Hans'] })).toEqual([chineseTarget])
  })

  it('supports bilingual, width-insensitive search and combines different filters', () => {
    const who = findRecord('who5', '1.0.0')!
    const chineseConcept = findRecord('academic_self_concept_chinese_zh_cn', '1.0.0')!

    expect(filterScaleCatalog(catalogRecords, { query: 'ＷＨＯ-５ 幸福感' })).toEqual([who, findRecord('who5', '1.1.0')])
    expect(filterScaleCatalog(catalogRecords, {
      query: 'academic self-concept',
      population: ['初中', '高中'],
      respondent: ['本人自评'],
      subject: ['语文'],
    })).toEqual([chineseConcept, findRecord('academic_self_concept_chinese_zh_cn', '1.1.0')])
    expect(filterScaleCatalog([chineseConcept], { population: ['初中'], subject: ['数学'] })).toEqual([])
  })

  it('includes related paths only by request and counts each version once', () => {
    const adexi = findRecord('adexi_v1', '2.0.0')!
    const resilience = findRecord('ars30_2016_zh_cn_research', '1.0.0')!
    const records = [adexi, resilience]

    expect(filterScaleCatalog(records, { leafId: 'cog.wm' })).toEqual([])
    expect(filterScaleCatalog(records, { leafId: 'cog.wm', includeRelated: true })).toEqual([adexi])
    expect(filterScaleCatalog(records, { groupId: 'emotion', includeRelated: true })).toEqual([resilience])
    expect(filterScaleCatalog(records, { groupId: 'learn', leafId: 'emotion.res', includeRelated: true })).toEqual([])
    const coverage = getScaleCatalogCoverage([adexi, adexi, resilience])
    expect(coverage.get('cog.ef')).toEqual({ main: 1, related: 0 })
    expect(coverage.get('cog.wm')).toEqual({ main: 0, related: 1 })
    expect(coverage.get('mh.mania')).toEqual({ main: 0, related: 0 })
  })
})
