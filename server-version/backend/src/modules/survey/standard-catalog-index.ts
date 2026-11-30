import { Prisma } from '@prisma/client'
import type { StandardCombinationEntryProduct } from '../assessment-governance/tool-entry-policy'
import { standardReleaseEntryProducts } from '../measurement-content/eligible-standard'
import { catalogClassificationTags, catalogTagsFromIds, scaleSourceClassificationTags, type CatalogClassificationTag } from '../scale/library/catalog-discovery'
import { listScaleInstrumentSources } from '../scale/onboarding/instrument-registry'
import type { Axis } from './standard-triplet.model'
import type { StandardRelease } from './standard-triplet.service'

type SourceKind = 'CODE_PACKAGE' | 'DB_IMPORTED'
type NativeStatus = 'DRAFT' | 'PUBLISHED' | 'DEPRECATED' | 'ARCHIVED'
type NativeVisibility = 'COURSE' | 'PUBLIC' | 'HIDDEN'

type NativeHeader = {
  toolKey: string
  instrumentVersion: string
  title: string
  sourceKind: SourceKind
  nativeStatus: NativeStatus
  nativeVisibility: NativeVisibility
  tagIds: string[]
  locale: string | null
}

type CatalogSearchMetadata = {
  abbreviation: string | null
  family: string | null
  construct: string | null
  locale: string | null
  respondentTypes: string[]
  minAge: number | null
  maxAge: number | null
  minGrade: number | null
  maxGrade: number | null
}

type ReleaseHeader = {
  id: string
  state: StandardRelease['state']
  combinationHash: string
  versions: Record<Axis, string>
  entries: StandardCombinationEntryProduct[]
}

type ReleaseRow = ReleaseHeader & CatalogSearchMetadata & {
  toolKey: string
  instrumentVersion: string
  title: string
  sourceKind: SourceKind
  tagIds: string[]
  primaryDomain: string | null
}

type CatalogItem = CatalogSearchMetadata & {
  toolKey: string
  instrumentVersion: string
  title: string
  sourceKind: SourceKind
  nativeStatus: NativeStatus | null
  nativeVisibility: NativeVisibility | null
  sourceOnly: boolean
  governanceAvailable: boolean
  identityConflict: boolean
  legacySearchTerms: string[]
  releases: ReleaseHeader[]
}

const emptyMetadata: CatalogSearchMetadata = {
  abbreviation: null,
  family: null,
  construct: null,
  locale: null,
  respondentTypes: [],
  minAge: null,
  maxAge: null,
  minGrade: null,
  maxGrade: null,
}

const identity = (row: Pick<CatalogItem, 'toolKey' | 'instrumentVersion' | 'sourceKind'>) =>
  JSON.stringify([row.toolKey, row.instrumentVersion, row.sourceKind])

const metadata = Prisma.sql`r.snapshot#>'{parts,CONTENT,reference,metadata}'`
const importedReference = Prisma.sql`${metadata}->'databaseSource'`
const catalog = Prisma.sql`${metadata}->'catalog'`
const population = Prisma.sql`${catalog}->'population'`
const searchTerms = (tags: CatalogClassificationTag[], existing: string[] = []) =>
  [...new Set([...existing, ...tags.flatMap(tag => [tag.id, tag.label])])]

/** System management list hints only. The router checks the system role.
 * Exact new-use workflows still reevaluate admission and recipient authority. */
export async function readStandardCatalogIndex(db: Pick<Prisma.TransactionClient, '$queryRaw'>): Promise<{ list: CatalogItem[] }> {
  const { joins, entries } = standardReleaseEntryProducts('r')
  const [index] = await db.$queryRaw<Array<{ native: NativeHeader[]; releases: ReleaseRow[] }>>(Prisma.sql`
    WITH installed AS (
      SELECT CASE WHEN standard_source_kind='DB_IMPORTED' THEN standard_tool_key ELSE code END AS "toolKey",
        instrument_version AS "instrumentVersion", name AS title, standard_source_kind AS "sourceKind",
        status AS "nativeStatus", visibility AS "nativeVisibility", tags AS "tagIds", definition#>>'{versionAxes,locale}' AS locale
      FROM scales WHERE instrument_class='STANDARD' AND library_entry_id IS NULL
    ), combinations AS (
      SELECT r.tool_key AS "toolKey", r.snapshot->>'instrumentVersion' AS "instrumentVersion",
        COALESCE(${catalog}#>>'{identity,canonicalName}',${metadata}->>'title',r.snapshot->>'title',r.tool_key) AS title,
        CASE WHEN ${importedReference} IS NULL THEN 'CODE_PACKAGE' ELSE 'DB_IMPORTED' END AS "sourceKind",
        ${catalog}#>>'{identity,abbreviation}' AS abbreviation,
        ${catalog}#>>'{identity,instrumentFamily}' AS family, ${catalog}#>>'{construct,constructDefinition}' AS construct,
        ${catalog}#>>'{construct,primaryDomain}' AS "primaryDomain",
        COALESCE(${catalog}#>'{construct,constructOverlapTags}','[]'::jsonb) AS "tagIds",
        COALESCE(r.snapshot#>>'{definition,versionAxes,locale}',
          r.snapshot#>>'{parts,CONTENT,reference,metadata,executable,contentLocale}',
          r.snapshot#>>'{parts,CONTENT,reference,metadata,instruction,language}') AS locale,
        COALESCE(${population}->'respondentTypes','[]'::jsonb) AS "respondentTypes",
        ${population}->'minAge' AS "minAge", ${population}->'maxAge' AS "maxAge",
        ${population}#>'{gradeRange,minGrade}' AS "minGrade", ${population}#>'{gradeRange,maxGrade}' AS "maxGrade",
        r.id, r.state, r.combination_hash AS "combinationHash", r.created_at,
        jsonb_build_object('CONTENT',r.snapshot#>>'{parts,CONTENT,version}',
          'PARAMETERS',r.snapshot#>>'{parts,PARAMETERS,version}', 'REPORT',r.snapshot#>>'{parts,REPORT,version}') AS versions,
        ${entries} AS entries
      FROM survey_standard_releases r ${joins}
      WHERE r.snapshot->>'instrumentVersion'=r.snapshot#>>'{parts,CONTENT,sourceVersion}'
        AND (${importedReference} IS NULL OR (
          ${importedReference}->>'kind'='DB_IMPORTED' AND ${importedReference}->>'toolKey'=r.tool_key
          AND ${importedReference}->>'instrumentVersion'=r.snapshot->>'instrumentVersion'
          AND ${importedReference}->>'contentHash'=r.snapshot#>>'{parts,CONTENT,hash}'
        ))
    )
    SELECT COALESCE((SELECT jsonb_agg(to_jsonb(installed)) FROM installed),'[]'::jsonb) AS native,
      COALESCE((SELECT jsonb_agg(to_jsonb(combinations)-'created_at' ORDER BY created_at DESC,id DESC) FROM combinations),'[]'::jsonb) AS releases
  `)

  const byIdentity = new Map<string, CatalogItem>()
  for (const source of listScaleInstrumentSources()) {
    const item: CatalogItem = {
      toolKey: source.identity.instrumentKey,
      instrumentVersion: source.identity.instrumentVersion,
      title: source.catalog.identity.canonicalName,
      abbreviation: source.catalog.identity.abbreviation ?? null,
      family: source.catalog.identity.instrumentFamily ?? null,
      construct: source.catalog.construct.constructDefinition ?? null,
      locale: source.executable?.contentLocale ?? source.localization?.targetLocale ?? null,
      respondentTypes: [...source.catalog.population.respondentTypes],
      minAge: source.catalog.population.minAge ?? null,
      maxAge: source.catalog.population.maxAge ?? null,
      minGrade: source.catalog.population.gradeRange?.minGrade ?? null,
      maxGrade: source.catalog.population.gradeRange?.maxGrade ?? null,
      sourceKind: 'CODE_PACKAGE',
      nativeStatus: null,
      nativeVisibility: null,
      sourceOnly: !source.executable,
      governanceAvailable: true,
      identityConflict: false,
      legacySearchTerms: searchTerms(scaleSourceClassificationTags(source)),
      releases: [],
    }
    byIdentity.set(identity(item), item)
  }
  for (const { tagIds, ...native } of index?.native ?? []) {
    const key = identity(native)
    const item = byIdentity.get(key)
    const tags = catalogTagsFromIds(tagIds)
    if (item) {
      item.nativeStatus = native.nativeStatus
      item.nativeVisibility = native.nativeVisibility
      item.sourceOnly = false
      item.legacySearchTerms = searchTerms(tags, item.legacySearchTerms)
    } else {
      byIdentity.set(key, { ...emptyMetadata, ...native, sourceOnly: false, governanceAvailable: false, identityConflict: false,
        legacySearchTerms: searchTerms(tags), releases: [] })
    }
  }
  for (const row of index?.releases ?? []) {
    const { id, state, combinationHash, versions, entries, tagIds, primaryDomain, ...metadata } = row
    const key = identity(metadata)
    const item = byIdentity.get(key) ?? {
      ...metadata, nativeStatus: null, nativeVisibility: null, sourceOnly: false,
      governanceAvailable: true, identityConflict: false, legacySearchTerms: [], releases: [],
    }
    if (item.releases.length === 0) {
      // A saved historical or imported C may lack a registry source. Use its
      // newest frozen header to fill only unknown discovery details.
      item.abbreviation ??= metadata.abbreviation
      item.family ??= metadata.family
      item.construct ??= metadata.construct
      item.locale ??= metadata.locale
      item.minAge ??= metadata.minAge
      item.maxAge ??= metadata.maxAge
      item.minGrade ??= metadata.minGrade
      item.maxGrade ??= metadata.maxGrade
      if (!item.respondentTypes.length) item.respondentTypes = metadata.respondentTypes
      const releaseTags = catalogClassificationTags({ constructOverlapTags: tagIds, primaryDomain: primaryDomain ?? undefined }, {
        population: { respondentTypes: metadata.respondentTypes, minAge: metadata.minAge ?? undefined, maxAge: metadata.maxAge ?? undefined,
          ...(metadata.minGrade !== null && metadata.maxGrade !== null ? {
            gradeRange: { minGrade: metadata.minGrade, maxGrade: metadata.maxGrade },
          } : {}) },
        targetLocale: metadata.locale ?? undefined,
      })
      item.legacySearchTerms = searchTerms(releaseTags, item.legacySearchTerms)
    }
    item.sourceOnly = false
    item.governanceAvailable = true
    item.releases.push({ id, state, combinationHash, versions, entries })
    byIdentity.set(key, item)
  }

  const list = [...byIdentity.values()].sort((a, b) =>
    a.toolKey.localeCompare(b.toolKey) || a.instrumentVersion.localeCompare(b.instrumentVersion)
    || a.sourceKind.localeCompare(b.sourceKind))
  for (const item of list) {
    const otherKind = item.sourceKind === 'CODE_PACKAGE' ? 'DB_IMPORTED' : 'CODE_PACKAGE'
    if (byIdentity.has(identity({ ...item, sourceKind: otherKind }))) {
      item.identityConflict = true
      item.governanceAvailable = false
    }
  }
  return { list }
}
