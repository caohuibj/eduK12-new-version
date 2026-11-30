import { Prisma, type PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { AdminPermissionError } from '../admin-permissions/service'
import registered from '../cognitive/generated/identities.json'
import { listNativeTaxonomyConfigOverrides, resolveNativeTaxonomy } from '../cognitive/library/native-taxonomy'
import { nonNativeTaxonomyMappings } from '../cognitive/library/non-native-taxonomy'
import {
  cognitiveTaxonomyDomains, cognitiveSuitePurposes, getCognitiveConstruct, getCognitiveDomain,
} from '../cognitive/library/taxonomy'
import { toolLicenseProductSchema, toolLicenseToolDirectoryQuery, type ToolLicenseProduct } from './contracts'
import { eligibleLicenseSourcesSql } from './directory-sources'
import type { LicenseTool } from './directory'
import { toolTagInput } from './tag-storage'

type Db = PrismaClient | Prisma.TransactionClient
type Search = Omit<z.input<typeof toolLicenseToolDirectoryQuery>, 'product'>
type Classification = {
  binding: readonly string[]
  preferred?: boolean
  label: string
  primary?: string
  secondary: readonly string[]
  covered?: readonly string[]
  purpose?: string
  aliases: readonly string[]
  rationale: string
  metrics: readonly string[]
}

const classifications: Classification[] = []
for (const { testType, engineVersion, scoringVersion } of registered.identities) {
  const mapping = resolveNativeTaxonomy(testType, engineVersion, scoringVersion)
  if (mapping) classifications.push({
    ...mapping, binding: ['COGNITIVE', testType, engineVersion, scoringVersion],
    preferred: mapping === resolveNativeTaxonomy(testType),
  })
}
const exactBindings: string[][] = []
for (const override of listNativeTaxonomyConfigOverrides()) {
  const {testType, engineVersion, scoringVersion, configVersion, profile, mapping} = override
  const binding = ['COGNITIVE', testType, engineVersion, scoringVersion, configVersion, profile]
  classifications.push({...mapping, binding, preferred: false})
  exactBindings.push(binding)
}
for (const mapping of nonNativeTaxonomyMappings) {
  classifications.push({ ...mapping, binding: [mapping.family, mapping.toolKey, mapping.version] })
}

const normalize = (term: string) => term.normalize('NFKC').toLowerCase().trim()
const suiteTerms = new Map(cognitiveSuitePurposes.map(term => [term.key, term]))
const constructPath = (key: string) => getCognitiveDomain(key.slice(0, 2))!.label + ' → ' + getCognitiveConstruct(key)!.label
const index = classifications.map(mapping => {
  const constructs = mapping.primary ? [mapping.primary, ...mapping.secondary] : [...mapping.secondary]
  const domains = [...new Set([...constructs.map(key => key.slice(0, 2)), ...(mapping.covered ?? [])])]
  const purpose = mapping.purpose ? suiteTerms.get(mapping.purpose) : undefined
  const primaryPath = mapping.primary ? constructPath(mapping.primary)
    : purpose ? '综合测量工具 → ' + purpose.label : domains.map(key => getCognitiveDomain(key)!.label).join('、')
  const categories = constructs.map(key => {
    const term = getCognitiveConstruct(key)!
    return {terms:[term.label,...term.aliases].map(normalize), reason:(mapping.primary === key ? '主分类' : '相关构念') + ' · ' + term.label}
  })
  for (const key of domains) {
    const label = getCognitiveDomain(key)!.label
    categories.push({terms:[normalize(label)],reason:(mapping.primary?.slice(0,2) === key ? '主分类' : '覆盖领域') + ' · ' + label})
  }
  if (purpose) categories.push({terms:[purpose.label,...purpose.aliases].map(normalize),reason:'综合用途 · ' + purpose.label})
  const names = [mapping.label, ...mapping.aliases].map(normalize)
  return { mapping, constructs, domains, primaryPath, names, categories }
})

function csv(value: string | undefined, known: (key: string) => unknown) {
  if (!value) return []
  const keys = [...new Set(value.split(','))]
  if (keys.some(key => !known(key))) throw new AdminPermissionError(400, '认知分类无效')
  return keys
}

function directoryInput(product: ToolLicenseProduct, raw: Search) {
  const parsed = toolLicenseToolDirectoryQuery.safeParse({ ...raw, product })
  if (!parsed.success) throw new AdminPermissionError(400, '工具授权目录参数无效')
  const { q, key, suite, page, tag, domains, constructs } = parsed.data
  if (suite && suite !== 'all' && !suiteTerms.has(suite)) throw new AdminPermissionError(400, '综合测量用途无效')
  const parsedTag = toolTagInput.optional().safeParse(tag)
  if (!parsedTag.success) throw new AdminPermissionError(400, '工具标签无效')
  return { q, key, suite, page, tag: parsedTag.data, domains: csv(domains, getCognitiveDomain), constructs: csv(constructs, getCognitiveConstruct) }
}
type Input = ReturnType<typeof directoryInput>

function selection(entry: typeof index[number], input: Input) {
  const { mapping, constructs, domains } = entry
  const domain = input.domains.find(key => domains.includes(key) && !input.constructs.some(child => child.startsWith(key + '.')))
  const construct = input.constructs.find(key => constructs.includes(key))
  const purposeMatch = !input.suite || (input.suite === 'all' ? mapping.binding[0] === 'BUNDLE' : mapping.purpose === input.suite)
  const allowed = purposeMatch && (Boolean(domain || construct) || !(input.domains.length || input.constructs.length))
  let reason: string | null = null
  if (construct && construct !== mapping.primary) reason = '相关构念 · ' + getCognitiveConstruct(construct)!.label
  if (!construct && domain && mapping.primary?.slice(0, 2) !== domain) reason = '覆盖领域 · ' + getCognitiveDomain(domain)!.label
  const needle = normalize(input.q)
  let rank: number | null = null
  if (needle && entry.names.includes(needle)) rank = 0
  else if (needle && entry.names.some(term => term.includes(needle))) rank = 1
  else if (needle) {
    const matched = entry.categories.find(category => category.terms.some(term => term.includes(needle)))
    if (matched) {
      rank = 2
      reason ??= matched.reason
    }
  }
  return { allowed, reason, rank }
}

// Approved profiles carry config version and profile as the last two parts.
// Exact reviewed protocols override their engine/scorer mapping on all read paths.
const effectiveBinding = Prisma.sql`CASE WHEN src.binding->>0='COGNITIVE'
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(${JSON.stringify(exactBindings)}::jsonb) override(binding)
    WHERE override.binding=src.binding)
  THEN (src.binding - 5) - 4 ELSE src.binding END`

// Bind the reviewed source identity before filtering. Two versions sharing a
// commercial key can have different classifications or different entry approvals.
function classifiedSources(product: ToolLicenseProduct, input: Input) {
  const filterActive = Boolean(input.suite || input.domains.length || input.constructs.length)
  const lookups = index.map((entry, id) => ({
    binding: entry.mapping.binding, label: entry.mapping.label, preferred: entry.mapping.preferred ?? true, id, ...selection(entry, input),
  }))
  const q = input.q.normalize('NFKC')
  const tagJoin = input.tag ? Prisma.sql`JOIN tool_catalog_tag_sets tags ON tags.product=${product} AND tags.tool_key=src.key
    AND tags.labels @> ${JSON.stringify([{key:input.tag.key}])}::jsonb` : Prisma.empty
  return Prisma.sql`WITH sources AS (
    SELECT src.key,src.name,src.family,src.binding,src.version
    FROM (${eligibleLicenseSourcesSql(product)}) src ${tagJoin}
    WHERE src.key IS NOT NULL AND NULLIF(btrim(src.name),'') IS NOT NULL
      ${input.key ? Prisma.sql`AND src.key=${input.key}` : Prisma.empty}
  ), entries AS (
    SELECT src.key,src.name,src.family,src.version,m.id,m.label,m.reason,m.preferred,
      COALESCE(m.allowed,${!filterActive}) AS allowed,
      CASE WHEN ${q}='' OR lower(name)=lower(${q}) OR lower(src.key)=lower(${q}) THEN 0
        ELSE LEAST(m.rank, CASE WHEN strpos(lower(name),lower(${q}))>0 OR strpos(lower(src.key),lower(${q}))>0 THEN 1 END)
      END AS rank
    FROM sources src LEFT JOIN jsonb_to_recordset(${JSON.stringify(lookups)}::jsonb)
      AS m(binding jsonb,id int,label text,preferred boolean,allowed boolean,rank int,reason text) ON m.binding=${effectiveBinding}
  )`
}

type RankedRow = LicenseTool & { id: number | null; reason: string | null; versions: number }
function present({ key, name, family, id, reason, versions }: RankedRow) {
  const entry = id != null && index[id]
  const scope = family === 'BUNDLE' ? '整套' : versions > 1 ? '此许可覆盖多个配置'
    : (family === 'COGNITIVE' && entry) ? '按工具授权' : ''
  return { key, name, family, ...(entry ? {taxonomy:{label:entry.mapping.label, primaryPath:entry.primaryPath,
    scope, ...(reason ? {matchReason:reason} : {})}} : scope ? {taxonomy:{label:name,primaryPath:'',scope}} : {}) }
}

async function rows(db: Db, product: ToolLicenseProduct, input: Input, limit: number, offset: number) {
  const query = classifiedSources(product, input)
  // The count includes every eligible configuration of the commercial key,
  // including those outside the current construct/keyword match.
  return db.$queryRaw<RankedRow[]>(Prisma.sql`${query}, grouped AS (
    SELECT key,family,count(DISTINCT version)::int AS versions FROM entries GROUP BY key,family
  ), hits AS (
    SELECT DISTINCT ON (key,family) key,family,name,rank,id,label,reason
    FROM entries WHERE allowed AND rank IS NOT NULL
    ORDER BY key,family,rank,preferred DESC NULLS LAST,id NULLS LAST,name COLLATE "C",version COLLATE "C"
  )
  SELECT hits.key,hits.name,hits.family,hits.id,hits.reason,grouped.versions
  FROM hits JOIN grouped USING (key,family)
  ORDER BY hits.rank,COALESCE(hits.label,hits.name) COLLATE "C",hits.key COLLATE "C" LIMIT ${limit} OFFSET ${offset}`)
}

const pageSize = 25
export async function listLicenseTools(db: Db, product: ToolLicenseProduct, raw: Search = {}) {
  const input = directoryInput(product, raw)
  const page = await rows(db, product, input, pageSize + 1, (input.page - 1) * pageSize)
  return {list:page.slice(0, pageSize).map(present), hasMore:page.length > pageSize}
}

export async function listCurrentLicenseSet(db: Db, product: ToolLicenseProduct, raw: Search = {}) {
  const max = 2000
  const results = await rows(db, product, directoryInput(product, raw), max + 1, 0)
  if (results.length > max) throw new AdminPermissionError(409, '当前匹配工具超过 2000 项，请缩小工具范围')
  return {list:results.map(present)}
}

export async function getLicenseToolDetails(db: Db, product: ToolLicenseProduct, raw: Search) {
  const input = directoryInput(product, raw)
  if (!input.key) throw new AdminPermissionError(400, '请选择工具')
  const result = await db.$queryRaw<Array<{name:string;version:string;id:number|null;matched:boolean}>>(Prisma.sql`
    ${classifiedSources(product, input)}
    SELECT DISTINCT name,version,id,(allowed AND rank IS NOT NULL) AS matched FROM entries
    WHERE version IS NOT NULL ORDER BY matched DESC,version,name,id`)
  return {versions:result.map(row => {
    const entry = row.id != null ? index[row.id] : undefined
    return {name:row.name,version:row.version,matched:row.matched,primaryPath:entry?.primaryPath ?? '',
      rationale:entry?.mapping.rationale ?? '',metrics:entry?.mapping.metrics ?? []}
  })}
}

export async function listLicenseTaxonomy(db: Db, product: ToolLicenseProduct) {
  toolLicenseProductSchema.parse(product)
  const facets = index.map(({mapping,domains,constructs}) => ({
    binding:mapping.binding,
    keys:[...domains,...constructs,...(mapping.binding[0] === 'BUNDLE' ? ['suite'] : []),...(mapping.purpose ? [mapping.purpose] : [])],
  }))
  const result = await db.$queryRaw<Array<{facet:string;count:number}>>(Prisma.sql`
    SELECT facet,COUNT(DISTINCT src.key)::int AS count FROM (${eligibleLicenseSourcesSql(product)}) src
    JOIN jsonb_to_recordset(${JSON.stringify(facets)}::jsonb) AS m(binding jsonb,keys jsonb) ON m.binding=${effectiveBinding}
    CROSS JOIN LATERAL jsonb_array_elements_text(m.keys) AS f(facet)
    WHERE src.key IS NOT NULL AND NULLIF(btrim(src.name),'') IS NOT NULL GROUP BY facet`)
  const counts = new Map(result.map(row => [row.facet, row.count]))
  const counted = ({ key, label }: {key:string;label:string}) => ({key,label,count:counts.get(key) ?? 0})
  return {
    domains:cognitiveTaxonomyDomains.map(domain => ({...counted(domain),constructs:domain.constructs.map(counted)})),
    suitePurposes:cognitiveSuitePurposes.map(counted), suiteCount:counts.get('suite') ?? 0,
  }
}
