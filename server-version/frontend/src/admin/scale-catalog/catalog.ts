import taxonomy from './taxonomy.json'

export type ScaleCatalogLeaf = {
  id: string
  label: string
  en: string
  def: string
}

export type ScaleCatalogGroup = {
  id: string
  label: string
  en: string
  apa: string
  scope: string
  children: readonly ScaleCatalogLeaf[]
}

export type ScaleCatalogRecord = {
  key: string
  version: string
  title: string
  groupId: string | null
  leafId: string | null
  relatedLeafIds: readonly string[]
  aliases: readonly string[]
  population: readonly string[]
  respondent: readonly string[]
  subject: readonly string[]
  context: readonly string[]
  contentLocale: string | null
  targetLocale: string | null
  sourceKind: 'EXECUTABLE' | 'CATALOG_ONLY' | 'UNKNOWN'
  populationDetail?: string
  sourceUrl?: string
  registerUrl?: string
  taxonomyReviewUrl?: string
  classificationReview?: string
}

type ScaleCatalogAssignment = {
  key: string
  version: string
  title: string
  leafId: string
  relatedLeafIds?: readonly string[]
  aliases: readonly string[]
  population?: readonly string[]
  respondent?: readonly string[]
  subject?: readonly string[]
  context?: readonly string[]
  contentLocale?: string
  targetLocale?: string
  sourcePath?: string
  sourceUrl?: string
  registerRange?: string
  taxonomyReviewRange?: string
}

export type ScaleCatalogAssignments = {
  schemaVersion: number
  sourceRevision: string
  reviewWorkbookUrl: string | null
  registerSheetId: number
  taxonomyReviewSheetId: number
  assignments: readonly ScaleCatalogAssignment[]
}

export type ScaleCatalogFilters = {
  query?: string
  groupId?: string
  leafId?: string
  includeRelated?: boolean
  unclassified?: boolean
  population?: readonly string[]
  respondent?: readonly string[]
  subject?: readonly string[]
  context?: readonly string[]
  locale?: readonly string[]
}

export const SCALE_CATALOG_TAXONOMY: readonly ScaleCatalogGroup[] = taxonomy

const taxonomyByLeaf = new Map(SCALE_CATALOG_TAXONOMY.flatMap(group =>
  group.children.map(leaf => [leaf.id, { group, leaf }] as const),
))

export function getScaleCatalogLeaf(leafId: string | null) {
  return leafId ? taxonomyByLeaf.get(leafId) : undefined
}

export function scaleCatalogRecordId(key: string, version: string): string {
  return JSON.stringify([key, version])
}

function workbookRangeUrl(workbookUrl: string | null, sheetId: number, range?: string): string | undefined {
  return workbookUrl && range ? workbookUrl + '#gid=' + sheetId + '&range=' + range : undefined
}

export function readScaleCatalogRecords(payload: ScaleCatalogAssignments): readonly ScaleCatalogRecord[] {
  if (payload?.schemaVersion !== 1 || !Array.isArray(payload.assignments)) {
    throw new Error('无法读取此版本的量表备案目录')
  }
  return payload.assignments.map((row: ScaleCatalogAssignment) => {
    const path = getScaleCatalogLeaf(row.leafId)
    return {
      key: row.key,
      version: row.version,
      title: row.title,
      groupId: path?.group.id ?? null,
      leafId: path?.leaf.id ?? null,
      relatedLeafIds: (row.relatedLeafIds ?? []).filter(id => getScaleCatalogLeaf(id)),
      aliases: row.aliases,
      population: row.population ?? [],
      respondent: row.respondent ?? [],
      subject: row.subject ?? [],
      context: row.context ?? [],
      contentLocale: row.contentLocale ?? null,
      targetLocale: row.targetLocale ?? null,
      sourceKind: row.contentLocale ? 'EXECUTABLE' : 'CATALOG_ONLY',
      sourceUrl: row.sourceUrl ?? (row.sourcePath
        ? `https://github.com/caohuibj/eduK12-new-version/blob/${payload.sourceRevision}/${row.sourcePath}`
        : undefined),
      registerUrl: workbookRangeUrl(payload.reviewWorkbookUrl, payload.registerSheetId, row.registerRange),
      taxonomyReviewUrl: workbookRangeUrl(payload.reviewWorkbookUrl, payload.taxonomyReviewSheetId, row.taxonomyReviewRange),
    }
  })
}

export function createUnclassifiedScaleCatalogRecord(key: string, version: string, title: string): ScaleCatalogRecord {
  return {
    key,
    version,
    title,
    groupId: null,
    leafId: null,
    relatedLeafIds: [],
    aliases: [],
    population: [],
    respondent: [],
    subject: [],
    context: [],
    contentLocale: null,
    targetLocale: null,
    sourceKind: 'UNKNOWN',
  }
}

function normalize(text: string): string {
  return text.normalize('NFKC').toLowerCase()
}

function localeCode(locale: string | null): string {
  return locale?.toLowerCase() || 'und'
}

export function getScaleCatalogLocale(record: ScaleCatalogRecord): string {
  const locale = localeCode(record.contentLocale ?? record.targetLocale)
  if (locale === 'en' || locale.startsWith('en-')) return 'en'
  if (['zh-hans', 'zh-cn', 'zh-sg'].includes(locale)) return 'zh-Hans'
  if (['zh-hant', 'zh-tw', 'zh-hk', 'zh-mo'].includes(locale)) return 'zh-Hant'
  return locale
}

function selectedValuesMatch(values: readonly string[], selected?: readonly string[]): boolean {
  return !selected?.length || selected.some(value => values.includes(value))
}

function classifications(record: ScaleCatalogRecord, includeRelated?: boolean): string[] {
  const main = record.leafId ? [record.leafId] : []
  return includeRelated ? [...main, ...record.relatedLeafIds] : main
}

export function filterScaleCatalog<T extends ScaleCatalogRecord>(records: readonly T[], filters: ScaleCatalogFilters): T[] {
  const query = normalize(filters.query?.trim() ?? '')
  const terms = query ? query.split(/\s+/) : []
  const selectedLocales = filters.locale?.map(value => localeCode(value))

  return records.filter(record => {
    if (filters.unclassified && record.leafId) return false
    if (!selectedValuesMatch(record.population, filters.population)
      || !selectedValuesMatch(record.respondent, filters.respondent)
      || !selectedValuesMatch(record.subject, filters.subject)
      || !selectedValuesMatch(record.context, filters.context)) return false
    if (!selectedValuesMatch([
      localeCode(record.contentLocale ?? record.targetLocale),
      localeCode(getScaleCatalogLocale(record)),
    ], selectedLocales)) return false

    const leafIds = classifications(record, filters.includeRelated)
    if ((filters.groupId || filters.leafId) && !leafIds.some(leafId =>
      (!filters.leafId || leafId === filters.leafId)
      && (!filters.groupId || getScaleCatalogLeaf(leafId)?.group.id === filters.groupId),
    )) return false

    if (!terms.length) return true
    const categoryTerms = leafIds.flatMap(leafId => {
      const path = getScaleCatalogLeaf(leafId)
      return path ? [path.group.label, path.group.en, path.leaf.label, path.leaf.en, leafId] : []
    })
    const searchText = normalize([
      record.key, record.version, record.title, ...record.aliases, ...record.subject, ...categoryTerms,
    ].join(' '))
    return terms.every(term => searchText.includes(term))
  })
}

export type ScaleCatalogCoverage = { main: number; related: number }

export function getScaleCatalogCoverage(records: readonly ScaleCatalogRecord[]): Map<string, ScaleCatalogCoverage> {
  const coverage = new Map<string, ScaleCatalogCoverage>([...taxonomyByLeaf.keys()].map(id => [id, { main: 0, related: 0 }]))
  const seen = new Set<string>()

  for (const record of records) {
    const id = scaleCatalogRecordId(record.key, record.version)
    if (seen.has(id)) continue
    seen.add(id)

    const main = record.leafId ? coverage.get(record.leafId) : undefined
    if (main) main.main++
    for (const leafId of new Set(record.relatedLeafIds)) {
      const related = coverage.get(leafId)
      if (related && leafId !== record.leafId) related.related++
    }
  }
  return coverage
}
