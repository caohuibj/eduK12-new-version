import {useId, useMemo, useRef, useState, type KeyboardEvent} from 'react'
import {ArrowRight, BookOpen, ChevronDown, ChevronRight, Filter, Search, X} from 'lucide-react'
import type {StandardCatalogIndexRow, StandardCatalogProduct, StandardCatalogScopeTarget, StandardState} from '../../api/surveyStandard'
import {
  createUnclassifiedScaleCatalogRecord, filterScaleCatalog, getScaleCatalogCoverage, getScaleCatalogLeaf, getScaleCatalogLocale,
  SCALE_CATALOG_TAXONOMY, scaleCatalogRecordId,
  type ScaleCatalogFilters, type ScaleCatalogRecord,
} from './catalog'
import './ScaleCatalogBrowser.css'

type Identity = {toolKey: string; instrumentVersion: string}
type Target = Identity & {title: string}
type Release = StandardCatalogIndexRow['releases'][number]
type CatalogRow = ScaleCatalogRecord & {
  releases: readonly Release[]
  nativeStatus?: string | null
  nativeVisibility?: string | null
  governanceAvailable: boolean
  identityConflict: boolean
}
type Position = {groupId?: string; leafId?: string; unclassified?: boolean}
type CoverageMode = 'all' | 'main' | 'related' | 'empty'
type FacetKey = 'population' | 'respondent' | 'locale' | 'publication' | 'entry' | 'subject' | 'context' | 'native'
type FacetOption = {value: string; label: string}
type FacetSelection = Partial<Record<FacetKey, readonly string[]>>

export type ScaleCatalogBrowserProps = {
  reviewedRecords: readonly ScaleCatalogRecord[]
  runtimeRows: readonly StandardCatalogIndexRow[]
  runtimeLoading: boolean
  runtimeError: string
  onRuntimeRetry: () => void
  onOpenGovernance: (target: Target) => void
  onOpenAuthorizationPreview: (scope: readonly StandardCatalogScopeTarget[], products: readonly StandardCatalogProduct[]) => void
}

const pageSize = 12
const noPublication = 'NO_RELEASE'
const conflictingSource = 'IDENTITY_CONFLICT'
const entryLabels: Record<StandardCatalogProduct, string> = {
  SCHOOL: 'School',
  TEACHER: 'Teacher',
  TRAINING: 'Training',
  SURVEY: 'Survey',
}
const entries = Object.keys(entryLabels) as StandardCatalogProduct[]
const releaseLabels: Record<StandardState['state'], string> = {
  ONLINE: '已上线',
  APPROVED: '已批准，待试运行',
  TRIAL_RUNNING: '试运行中',
  TRIAL_FAILED: '试运行未通过',
  WITHDRAWN: '已撤下',
}
const publications = [
  ...Object.entries(releaseLabels).map(([value, label]) => ({value, label})),
  {value: noPublication, label: '暂无发布组合'},
  {value: conflictingSource, label: '来源标识冲突'},
]
const facets: ReadonlyArray<{key: FacetKey; label: string}> = [
  {key: 'population', label: '适用对象'},
  {key: 'respondent', label: '作答人'},
  {key: 'locale', label: '题本语言'},
  {key: 'publication', label: '发布状态'},
  {key: 'entry', label: '已准入入口'},
  {key: 'subject', label: '学科'},
  {key: 'context', label: '场景'},
  {key: 'native', label: '原生题本状态'},
]
const coverageModes: ReadonlyArray<[CoverageMode, string]> = [
  ['all', '全部'], ['main', '有主分类'], ['related', '仅关联'], ['empty', '待收录'],
]
const localeLabels: Record<string, string> = {
  'zh-Hans': '简体中文',
  'zh-Hant': '繁体中文',
  en: '英语',
  und: '语言待核对',
}
const respondentLabels: Record<string, string> = {
  SELF: '本人自评', PARENT: '家长代评', TEACHER: '教师代评', OBSERVER: '观察者评定', CLINICIAN: '临床人员评定',
}
const nativeStatusLabels: Record<string, string> = {
  DRAFT: '原生题本草稿', PUBLISHED: '原生题本已发布', DEPRECATED: '原生题本已停用', ARCHIVED: '原生题本已归档',
}
const visibilityLabels: Record<string, string> = {PRIVATE: '私有', PUBLIC: '公开', HIDDEN: '隐藏'}
const collator = new Intl.Collator('zh-CN', {numeric: true})
const groupById = new Map(SCALE_CATALOG_TAXONOMY.map(group => [group.id, group]))
const localeNames = new Intl.DisplayNames(['zh-CN'], {type: 'language'})
const distinct = <T,>(items: readonly T[]) => [...new Set(items)]
const rowId = (row: ScaleCatalogRecord) => scaleCatalogRecordId(row.key, row.version)
const identity = (row: ScaleCatalogRecord): Identity => ({toolKey: row.key, instrumentVersion: row.version})
const target = (row: ScaleCatalogRecord): Target => ({...identity(row), title: row.title})
const localeLabel = (value: string) => {
  if (localeLabels[value]) return localeLabels[value]
  try { return localeNames.of(value) || value } catch { return value }
}
const searchTokens = (query: string) => query.normalize('NFKC').trim().toLowerCase().split(/\s+/u).filter(Boolean)
const safeExternalUrl = (raw: string | undefined) => {
  if (!raw) return undefined
  try {
    const url = new URL(raw)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined
  } catch {
    return undefined
  }
}

function runtimeAliases(row: StandardCatalogIndexRow) {
  return [row.abbreviation, row.family, row.construct, ...(row.legacySearchTerms ?? [])].filter((value): value is string => !!value)
}

function runtimePopulation(row: StandardCatalogIndexRow) {
  const types = row.minAge !== null && row.minAge >= 18 ? ['成年人']
    : row.maxAge !== null && row.maxAge < 18 ? ['未成年人'] : ['待核人群']
  const age = row.minAge !== null && row.maxAge !== null ? row.minAge + '–' + row.maxAge + ' 岁'
    : row.minAge !== null ? row.minAge + ' 岁及以上' : row.maxAge !== null ? row.maxAge + ' 岁及以下' : ''
  const grades = row.minGrade !== null && row.maxGrade !== null
    ? row.minGrade + '–' + row.maxGrade + ' 年级' : ''
  return {types, detail: [age, grades].filter(Boolean).join(' · ')}
}

function mergeCatalog(reviewedRecords: readonly ScaleCatalogRecord[], runtimeRows: readonly StandardCatalogIndexRow[]): CatalogRow[] {
  const index = new Map<string, StandardCatalogIndexRow[]>()
  for (const row of runtimeRows) {
    const key = scaleCatalogRecordId(row.toolKey, row.instrumentVersion)
    const found = index.get(key)
    if (found) found.push(row)
    else index.set(key, [row])
  }
  const releasesFor = (rows: readonly StandardCatalogIndexRow[]) =>
    [...new Map(rows.flatMap(row => row.releases.map(release => [release.id, release] as const))).values()]
  const hasConflict = (rows: readonly StandardCatalogIndexRow[]) =>
    rows.some(row => row.identityConflict) || new Set(rows.map(row => row.sourceKind)).size > 1
  const conflictRecord = (key: string, version: string, title: string): CatalogRow => ({
    ...createUnclassifiedScaleCatalogRecord(key, version, title),
    releases: [],
    governanceAvailable: false,
    identityConflict: true,
  })
  const runtimeRecord = (row: StandardCatalogIndexRow, runtime: readonly StandardCatalogIndexRow[]): CatalogRow => {
    if (hasConflict(runtime)) return conflictRecord(row.toolKey, row.instrumentVersion, row.title)
    const population = runtimePopulation(row)
    return {
      ...createUnclassifiedScaleCatalogRecord(row.toolKey, row.instrumentVersion, row.title),
      aliases: distinct(runtime.flatMap(runtimeAliases)),
      population: population.types,
      populationDetail: population.detail,
      respondent: row.respondentTypes.map(type => respondentLabels[type] ?? type),
      contentLocale: row.sourceOnly || row.locale === 'und' ? null : row.locale,
      targetLocale: row.sourceOnly && row.locale !== 'und' ? row.locale : null,
      sourceKind: row.sourceOnly ? 'CATALOG_ONLY' : 'EXECUTABLE',
      nativeStatus: row.nativeStatus,
      nativeVisibility: row.nativeVisibility,
      releases: releasesFor(runtime),
      governanceAvailable: runtime.some(item => item.governanceAvailable),
      identityConflict: false,
    }
  }
  const known = reviewedRecords.map(record => {
    const key = rowId(record)
    const runtime = index.get(key) ?? []
    const source = runtime.find(row => row.sourceKind === 'CODE_PACKAGE')
    index.delete(key)
    if (runtime.length && (!source || hasConflict(runtime))) return runtimeRecord(source ?? runtime[0], runtime)
    return {
      ...record,
      aliases: distinct([...record.aliases, ...runtime.flatMap(runtimeAliases)]),
      nativeStatus: source?.nativeStatus,
      nativeVisibility: source?.nativeVisibility,
      releases: releasesFor(runtime),
      governanceAvailable: runtime.some(row => row.governanceAvailable),
      identityConflict: false,
    }
  })
  const imported = [...index.values()].map(runtime =>
    runtimeRecord(runtime.find(item => item.sourceKind === 'CODE_PACKAGE') ?? runtime[0], runtime))
  return [...known, ...imported].sort((left, right) =>
    Number(right.releases.some(release => release.state === 'ONLINE')) - Number(left.releases.some(release => release.state === 'ONLINE'))
    || collator.compare(left.title, right.title) || collator.compare(left.key, right.key) || collator.compare(right.version, left.version))
}

function getFacetOptions(rows: readonly CatalogRow[]): Record<FacetKey, FacetOption[]> {
  function options(values: readonly string[], label: (value: string) => string = value => value) {
    return distinct(values).map(value => ({value, label: label(value)})).sort((a, b) => collator.compare(a.label, b.label))
  }
  return {
    population: options(rows.flatMap(row => row.population)),
    respondent: options(rows.flatMap(row => row.respondent)),
    locale: options(rows.map(getScaleCatalogLocale), localeLabel),
    publication: publications,
    entry: entries.map(value => ({value, label: entryLabels[value]})),
    subject: options(rows.flatMap(row => row.subject)),
    context: options(rows.flatMap(row => row.context)),
    native: options(Object.keys(nativeStatusLabels), value => nativeStatusLabels[value]),
  }
}

function matchesRuntime(row: CatalogRow, selection: FacetSelection) {
  if (selection.native?.length && (!row.nativeStatus || !selection.native.includes(row.nativeStatus))) return false
  const states = selection.publication ?? []
  const products = selection.entry ?? []
  if (!states.length && !products.length) return true
  if (row.identityConflict) return !products.length && states.includes(conflictingSource)
  if (!row.releases.length) return !products.length && states.includes(noPublication)
  return row.releases.some(release => matchesRelease(release, states, products))
}

function matchesRelease(release: Release, states: readonly string[], products: readonly string[]) {
  return (
    (!states.length || states.includes(release.state))
    && (!products.length || (release.state === 'ONLINE' && release.entries.some(product => products.includes(product))))
  )
}

function scopeTarget(row: CatalogRow, selection: FacetSelection): StandardCatalogScopeTarget {
  const releases = row.identityConflict ? [] : row.releases
    .filter(release => matchesRelease(release, selection.publication ?? [], selection.entry ?? []))
    .map(({id, combinationHash}) => ({id, combinationHash}))
  return {...identity(row), releases}
}

function publicationLabel(row: CatalogRow, loading: boolean, error: string) {
  if (loading) return '正在核验状态'
  if (error) return '状态待核验'
  if (row.identityConflict) return '来源标识冲突 · 待核对'
  const states = distinct(row.releases.map(release => release.state))
  if (states.includes('ONLINE')) return '已上线'
  if (!states.length) return '暂无发布组合'
  return states.length === 1 ? releaseLabels[states[0]] : '含多个发布状态'
}

function pathFor(position: Position) {
  if (position.unclassified) return '待分类'
  const group = position.groupId ? groupById.get(position.groupId) : undefined
  const leaf = position.leafId ? getScaleCatalogLeaf(position.leafId)?.leaf : undefined
  return [group?.label, leaf?.label].filter(Boolean).join(' / ')
}

function rowPath(row: ScaleCatalogRecord) {
  return !row.groupId || !row.leafId ? '待分类' : pathFor({groupId: row.groupId, leafId: row.leafId})
}

function languageInfo(row: ScaleCatalogRecord) {
  const value = row.contentLocale ?? row.targetLocale
  if (!value) return '语言待核对'
  const label = localeLabel(getScaleCatalogLocale(row))
  return (row.contentLocale ? '' : '目录目标语 · ') + label + '（' + value + '）'
}

function FacetOptions({label, options, selected, disabled = false, onToggle}: {
  label: string
  options: readonly FacetOption[]
  selected: readonly string[]
  disabled?: boolean
  onToggle: (value: string) => void
}) {
  return <fieldset className="scb-options" disabled={disabled}>
    <legend>{label}</legend>
    {options.length ? options.map(({value, label}) => <label className="scb-check" key={value}>
      <input type="checkbox" checked={selected.includes(value)} onChange={() => onToggle(value)}/>
      <span>{label}</span>
    </label>) : <p className="scb-muted">暂无可筛选值</p>}
  </fieldset>
}

function CatalogTaxonomy({coverage, onBrowse}: {
  coverage: ReturnType<typeof getScaleCatalogCoverage>
  onBrowse: (position: Position, related: boolean) => void
}) {
  const searchId = useId()
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<CoverageMode>('all')
  const [groupId, setGroupId] = useState(SCALE_CATALOG_TAXONOMY[0]?.id)
  const terms = searchTokens(query)
  const visible = SCALE_CATALOG_TAXONOMY.map(group => ({
    group,
    leaves: group.children.filter(leaf => {
      const count = coverage.get(leaf.id)
      const main = count?.main ?? 0
      const related = count?.related ?? 0
      const state = main ? 'main' : related ? 'related' : 'empty'
      const text = [group.label, group.en, group.id, leaf.label, leaf.en, leaf.id, leaf.def].join(' ').normalize('NFKC').toLowerCase()
      return (mode === 'all' || mode === state) && terms.every(term => text.includes(term))
    }),
  })).filter(item => item.leaves.length)
  const active = visible.find(item => item.group.id === groupId) ?? visible[0]
  const totalLeaves = SCALE_CATALOG_TAXONOMY.reduce((sum, group) => sum + group.children.length, 0)
  const notCollected = SCALE_CATALOG_TAXONOMY.flatMap(group => group.children)
    .filter(leaf => !coverage.get(leaf.id)?.main && !coverage.get(leaf.id)?.related).length

  return <section className="scb-framework" aria-label="完整分类体系">
    <header className="scb-framework-top">
      <div>
        <h3>完整分类体系</h3>
        <p className="scb-muted">{SCALE_CATALOG_TAXONOMY.length} 个一级领域 · {totalLeaves} 个二级构念 · {notCollected} 个待收录</p>
      </div>
      <label className="scb-search scb-framework-search" htmlFor={searchId}>
        <Search size={17} aria-hidden="true"/>
        <span className="scb-screen-reader">搜索分类</span>
        <input id={searchId} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索中文、英文或分类编码" maxLength={100}/>
      </label>
    </header>
    <div className="scb-coverage-filter" role="group" aria-label="全库覆盖筛选">
      {coverageModes.map(([key, label]) => <button key={key} type="button" aria-pressed={mode === key} onClick={() => setMode(key)}>{label}</button>)}
    </div>
    {!active ? <p className="scb-empty" role="status">没有符合条件的分类。</p> :
      <div className="scb-framework-grid">
        <aside className="scb-framework-domains">
          <h4>一级领域</h4>
          <label className="scb-mobile-domain">一级领域
            <select value={active.group.id} onChange={event => setGroupId(event.target.value)}>
              {visible.map(({group, leaves}) => <option key={group.id} value={group.id}>{group.label} · {leaves.length}</option>)}
            </select>
          </label>
          <ul>{visible.map(({group, leaves}) => <li key={group.id}>
            <button type="button" className="scb-tree-select" aria-pressed={active.group.id === group.id} onClick={() => setGroupId(group.id)}>
              <span>{group.label}</span><span className="scb-count">{leaves.length}</span>
            </button>
          </li>)}</ul>
        </aside>
        <div className="scb-framework-constructs">
          <header>
            <h4>{active.group.label}</h4>
            <p className="scb-muted" lang="en">{active.group.en}</p>
            <p>{active.group.scope}</p>
          </header>
          <ul>{active.leaves.map(leaf => {
            const counts = coverage.get(leaf.id)
            const main = counts?.main ?? 0
            const related = counts?.related ?? 0
            return <li key={leaf.id} className="scb-leaf">
              <div className="scb-leaf-info">
                <strong>{leaf.label}</strong><small lang="en">{leaf.en} · {leaf.id}</small>
                <p>{leaf.def}</p>
              </div>
              <div className="scb-leaf-actions">
                <small>{main ? '主分类 ' + main + ' · 关联 ' + related : related ? '仅关联 ' + related : '待收录 · 0 份'}</small>
                <button type="button" onClick={() => onBrowse({groupId: active.group.id, leafId: leaf.id}, !main && related > 0)} aria-label={'查找' + leaf.label + '量表'}>
                  查量表 <ArrowRight size={14} aria-hidden="true"/>
                </button>
              </div>
            </li>
          })}</ul>
        </div>
      </div>}
  </section>
}

function CatalogRowDetails({row, relatedMatch, runtimeLoading, runtimeError, onGovernance, onPreview}: {
  row: CatalogRow
  relatedMatch: boolean
  runtimeLoading: boolean
  runtimeError: string
  onGovernance?: () => void
  onPreview?: () => void
}) {
  const related = row.relatedLeafIds.map(key => getScaleCatalogLeaf(key))
    .flatMap(value => value ? [value.group.label + ' / ' + value.leaf.label] : [])
  const status = publicationLabel(row, runtimeLoading, runtimeError)
  const path = rowPath(row)
  const language = languageInfo(row)
  const sourceUrl = safeExternalUrl(row.sourceUrl)
  const registerUrl = safeExternalUrl(row.registerUrl)
  const reviewUrl = safeExternalUrl(row.taxonomyReviewUrl)
  const releaseStatusKnown = !runtimeLoading && !runtimeError
  const sourceKind = {EXECUTABLE: '有可执行题本', CATALOG_ONLY: '仅有目录资料', UNKNOWN: '题本构成待核对'}[row.sourceKind]
  return <details className="scb-record">
    <summary>
      <span className="scb-record-title">
        <strong>{row.title}</strong>
        <small>{path} · {language} · C {row.version}{relatedMatch && ' · 关联匹配'}</small>
      </span>
      <span className="scb-status" data-online={status === '已上线'}>{status}</span>
      <ChevronRight className="scb-record-arrow" size={16} aria-hidden="true"/>
    </summary>
    <div className="scb-record-body">
      <dl>
        <dt>工具编码</dt><dd>{row.key}</dd>
        <dt>主分类</dt><dd>{path}</dd>
        {related.length > 0 && <><dt>关联构念</dt><dd>{related.join('；')}</dd></>}
        <dt>题本语言</dt><dd>{language}</dd>
        <dt>题本构成</dt><dd>{sourceKind}</dd>
        {releaseStatusKnown && row.nativeStatus && <><dt>安装状态</dt><dd>{nativeStatusLabels[row.nativeStatus] ?? row.nativeStatus}</dd></>}
        {releaseStatusKnown && row.nativeVisibility && <><dt>原生目录可见性</dt><dd>{visibilityLabels[row.nativeVisibility] ?? row.nativeVisibility}</dd></>}
        <dt>适用对象</dt><dd>{[row.population.join('、'), row.populationDetail].filter(Boolean).join(' · ') || '待核对'}</dd>
        <dt>作答人</dt><dd>{row.respondent.join('、') || '待核对'}</dd>
        {row.subject.length > 0 && <><dt>学科</dt><dd>{row.subject.join('、')}</dd></>}
        {row.context.length > 0 && <><dt>场景</dt><dd>{row.context.join('、')}</dd></>}
        {row.classificationReview && <><dt>分类复核</dt><dd>{row.classificationReview}</dd></>}
      </dl>
      {releaseStatusKnown && row.identityConflict && <p className="scb-row-note">此工具编码与题本版本对应多个来源。核对来源后可继续管理。</p>}
      {releaseStatusKnown && row.releases.length > 0 && <section className="scb-releases" aria-label="当前环境发布组合">
        <h5>当前环境发布组合</h5>
        <ul>{row.releases.map(release => <li key={release.id}>
          <span className="scb-status" data-online={release.state === 'ONLINE'}>{releaseLabels[release.state]}</span>
          <span>C {release.versions.CONTENT} · P {release.versions.PARAMETERS} · R {release.versions.REPORT}</span>
          <small>{release.state === 'ONLINE' && release.entries.length ? '已准入 ' + release.entries.map(product => entryLabels[product]).join('、') : '无当前入口准入'}</small>
        </li>)}</ul>
      </section>}
      <div className="scb-row-actions">
        {onGovernance && <button type="button" onClick={onGovernance}>查阅治理 <ArrowRight size={14} aria-hidden="true"/></button>}
        {onPreview && <button type="button" onClick={onPreview}>预览此量表授权范围</button>}
        {sourceUrl && <a href={sourceUrl} target="_blank" rel="noreferrer">题本来源</a>}
        {registerUrl && <a href={registerUrl} target="_blank" rel="noreferrer">量表备案</a>}
        {reviewUrl && <a href={reviewUrl} target="_blank" rel="noreferrer">分类复核记录</a>}
      </div>
    </div>
  </details>
}

export default function ScaleCatalogBrowser({
  reviewedRecords, runtimeRows, runtimeLoading, runtimeError, onRuntimeRetry, onOpenGovernance, onOpenAuthorizationPreview,
}: ScaleCatalogBrowserProps) {
  const id = useId()
  const searchRef = useRef<HTMLInputElement>(null)
  const [view, setView] = useState<'lookup' | 'taxonomy'>('lookup')
  const [position, setPosition] = useState<Position>({})
  const [expanded, setExpanded] = useState<string[]>([])
  const [mobileTree, setMobileTree] = useState(false)
  const [query, setQuery] = useState('')
  const [selection, setSelection] = useState<FacetSelection>({})
  const [popover, setPopover] = useState<FacetKey | 'more' | null>(null)
  const [includeRelated, setIncludeRelated] = useState(false)
  const [page, setPage] = useState(1)

  const runtimeReady = !runtimeLoading && !runtimeError
  const catalog = useMemo(() => mergeCatalog(reviewedRecords, runtimeRows), [reviewedRecords, runtimeRows])
  const options = useMemo(() => getFacetOptions(catalog), [catalog])
  const fullCoverage = useMemo(() => getScaleCatalogCoverage(catalog), [catalog])
  const stableFilters: ScaleCatalogFilters = {
    query, population: selection.population, respondent: selection.respondent, locale: selection.locale,
    subject: selection.subject, context: selection.context, includeRelated,
  }
  const stableMatches = filterScaleCatalog(catalog, stableFilters)
  const eligible = runtimeReady ? stableMatches.filter(row => matchesRuntime(row, selection)) : stableMatches
  const currentCoverage = getScaleCatalogCoverage(eligible)
  const results = filterScaleCatalog(eligible, {...position, includeRelated})
  const maxPage = Math.max(1, Math.ceil(results.length / pageSize))
  const shownPage = Math.min(page, maxPage)
  const firstResult = (shownPage - 1) * pageSize
  const displayed = results.slice(firstResult, firstResult + pageSize)
  const groupCounts = new Map<string, number>()
  let unclassified = 0
  for (const row of eligible) {
    if (!row.groupId || !row.leafId) unclassified++
    const groups = new Set(row.groupId ? [row.groupId] : [])
    if (includeRelated) for (const leafId of row.relatedLeafIds) {
      const path = getScaleCatalogLeaf(leafId)
      if (path) groups.add(path.group.id)
    }
    for (const groupId of groups) groupCounts.set(groupId, (groupCounts.get(groupId) ?? 0) + 1)
  }
  const activePath = pathFor(position)
  const hasFilters = !!query.trim() || !!activePath || includeRelated || facets.some(({key}) => selection[key]?.length)
  const previewAvailable = runtimeReady && results.some(row => !row.identityConflict)
  const preview = (rows: readonly CatalogRow[]) => {
    if (previewAvailable) onOpenAuthorizationPreview(rows.map(row => scopeTarget(row, selection)), entries.filter(product => selection.entry?.includes(product)))
  }

  function choose(next: Position) {
    setPosition(next)
    const group = next.groupId
    if (group) setExpanded(current => current.includes(group) ? current : [...current, group])
    setPage(1)
  }
  function browse(next: Position, related: boolean) {
    choose(next)
    setIncludeRelated(related)
    setView('lookup')
    requestAnimationFrame(() => searchRef.current?.focus())
  }
  function toggleFacet(key: FacetKey, value: string) {
    setSelection(current => {
      const values = current[key] ?? []
      return {...current, [key]: values.includes(value) ? values.filter(item => item !== value) : [...values, value]}
    })
    setPage(1)
  }
  function clearFilters() {
    setQuery('')
    setSelection({})
    setPosition({})
    setIncludeRelated(false)
    setPage(1)
    searchRef.current?.focus()
  }
  function handleEscape(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape' || !popover) return
    setPopover(null)
    document.getElementById(id + '-' + popover)?.focus()
  }
  function selectedCount(key: FacetKey) { return selection[key]?.length ?? 0 }
  const moreFacets = facets.slice(5)
  const moreCount = moreFacets.reduce((sum, {key}) => sum + selectedCount(key), 0)

  const browseCount = position.leafId ? fullCoverage.get(position.leafId) : undefined
  const emptyText = position.leafId && !browseCount?.main && !browseCount?.related
    ? '此构念待收录，目前没有主分类或关联题本。'
    : position.leafId && !includeRelated && !browseCount?.main && browseCount?.related
      ? '此构念暂无主分类题本。勾选「含关联题本」可查阅关联版本。'
      : '没有符合条件的量表。可调整筛选或搜索工具编码。'

  return <section className="scale-catalog-browser" aria-label="标准量表目录" onKeyDown={handleEscape}
    onClick={event => {if (popover && event.target instanceof Element && !event.target.closest('.scb-facet')) setPopover(null)}}>
    <div className="scb-view-bar" role="group" aria-label="量表目录视图">
      <button type="button" aria-pressed={view === 'lookup'} onClick={() => setView('lookup')}><BookOpen size={17} aria-hidden="true"/>查量表</button>
      <button type="button" aria-pressed={view === 'taxonomy'} onClick={() => {setView('taxonomy'); setPopover(null)}}>完整分类体系</button>
    </div>
    <div hidden={view !== 'taxonomy'}><CatalogTaxonomy coverage={fullCoverage} onBrowse={browse}/></div>
    <div hidden={view !== 'lookup'}>
      <section className="scb-toolbar" aria-label="量表检索条件">
        <div className="scb-search-row">
          <label className="scb-search" htmlFor={id + '-query'}>
            <Search size={19} aria-hidden="true"/>
            <span className="scb-screen-reader">搜索量表</span>
            <input ref={searchRef} id={id + '-query'} type="search" value={query} placeholder="搜索名称、简称、工具编码或构念" autoComplete="off" maxLength={100}
              onFocus={() => setPopover(null)}
              onChange={event => {setQuery(event.target.value); setPage(1)}}/>
          </label>
          <button className="scb-preview" type="button" disabled={!previewAvailable} onClick={() => preview(results)}>预览授权范围 <ArrowRight size={16} aria-hidden="true"/></button>
        </div>
        <div className="scb-facets" role="group" aria-label="结构化筛选">
          {facets.slice(0, 5).map(({key, label}) => {
            const open = popover === key
            const disabled = !runtimeReady && (key === 'publication' || key === 'entry')
            const count = selectedCount(key)
            return <div className="scb-facet" key={key}>
              <button id={id + '-' + key} type="button" disabled={disabled} aria-expanded={open && !disabled} data-active={count > 0}
                onClick={() => setPopover(open ? null : key)}>
                {label}{count > 0 && ' · ' + count}<ChevronDown size={14} aria-hidden="true"/>
              </button>
              {open && !disabled && <div className="scb-menu">
                <FacetOptions label={label} options={options[key]} selected={selection[key] ?? []} onToggle={value => toggleFacet(key, value)}/>
              </div>}
            </div>
          })}
          <div className="scb-facet scb-facet-more">
            <button id={id + '-more'} type="button" aria-expanded={popover === 'more'} data-active={moreCount > 0}
              onClick={() => setPopover(popover === 'more' ? null : 'more')}>
              <Filter size={15} aria-hidden="true"/>更多筛选
              {moreCount > 0 && ' · ' + moreCount}
              <ChevronDown size={14} aria-hidden="true"/>
            </button>
            {popover === 'more' && <div className="scb-menu scb-more-menu">
              {moreFacets.map(({key, label}) => <FacetOptions key={key} label={label} options={options[key]} disabled={key === 'native' && !runtimeReady}
                selected={selection[key] ?? []} onToggle={value => toggleFacet(key, value)}/>)}
            </div>}
          </div>
          <label className="scb-check scb-related">
            <input type="checkbox" checked={includeRelated} onChange={event => {setIncludeRelated(event.target.checked); setPage(1)}}/>
            含关联题本
          </label>
        </div>
        <p className="scb-muted">同组多选取并集，跨组取交集。</p>
        {hasFilters && <div className="scb-chips" aria-label="已选条件">
          {query.trim() && <button type="button" aria-label={'移除关键词 ' + query.trim()} onClick={() => {setQuery(''); setPage(1); searchRef.current?.focus()}}>
            关键词 · {query.trim()}<X size={13} aria-hidden="true"/>
          </button>}
          {activePath && <button type="button" aria-label={'移除分类 ' + activePath} onClick={() => {choose({}); searchRef.current?.focus()}}>
            {activePath}<X size={13} aria-hidden="true"/>
          </button>}
          {includeRelated && <button type="button" aria-label="取消包含关联题本" onClick={() => {setIncludeRelated(false); setPage(1); searchRef.current?.focus()}}>
            含关联题本<X size={13} aria-hidden="true"/>
          </button>}
          {facets.flatMap(({key, label}) => (selection[key] ?? []).map(value => {
            const option = options[key].find(option => option.value === value)?.label ?? value
            return <button type="button" key={key + '/' + value} aria-label={'移除筛选 ' + label + ' · ' + option}
              onClick={() => {toggleFacet(key, value); searchRef.current?.focus()}}>
              {label} · {option}<X size={13} aria-hidden="true"/>
            </button>
          }))}
          <button type="button" className="scb-clear" onClick={clearFilters}>清除全部</button>
        </div>}
        {runtimeLoading && <p className="scb-muted" role="status">正在核验当前环境发布与准入状态。</p>}
        {runtimeError && <div className="scb-runtime-error" role="alert">
          <p>当前环境状态读取失败。状态筛选与授权预览暂不可用。{runtimeError}</p>
          <button type="button" onClick={onRuntimeRetry}>重新读取状态</button>
        </div>}
      </section>
      <div className="scb-workspace">
        <aside className="scb-sidebar" data-mobile-open={mobileTree}>
          <h3>测量内容</h3>
          <button type="button" className="scb-mobile-tree" aria-controls={id + '-tree'} aria-expanded={mobileTree} onClick={() => setMobileTree(open => !open)}>
            测量内容 <ChevronDown size={17} aria-hidden="true"/>
          </button>
          <nav id={id + '-tree'} aria-label="两级测量内容目录">
            <ul className="scb-tree">
              <li><button type="button" className="scb-tree-select" aria-pressed={!activePath} onClick={() => choose({})}>
                <span>全部量表</span><span className="scb-count">{eligible.length}</span>
              </button></li>
              {SCALE_CATALOG_TAXONOMY.filter(group => groupCounts.has(group.id) || position.groupId === group.id).map(group => {
                const open = expanded.includes(group.id)
                const groupId = id + '-group-' + group.id
                const selected = position.groupId === group.id && !position.leafId
                return <li key={group.id}>
                  <div className="scb-tree-branch">
                    <button type="button" className="scb-tree-expand" aria-label={(open ? '收起' : '展开') + group.label} aria-controls={groupId} aria-expanded={open}
                      onClick={() => setExpanded(current => open ? current.filter(item => item !== group.id) : [...current, group.id])}>
                      <ChevronRight size={16} aria-hidden="true"/>
                    </button>
                    <button type="button" className="scb-tree-select" aria-pressed={selected} onClick={() => choose({groupId: group.id})}>
                      <span>{group.label}</span><span className="scb-count">{groupCounts.get(group.id) ?? 0}</span>
                    </button>
                  </div>
                  <ul id={groupId} className="scb-tree-children" hidden={!open}>
                    {group.children.map(leaf => {
                      const coverage = currentCoverage.get(leaf.id)
                      const count = (coverage?.main ?? 0) + (includeRelated ? coverage?.related ?? 0 : 0)
                      if (!count && position.leafId !== leaf.id) return null
                      return <li key={leaf.id}><button type="button" className="scb-tree-select" aria-pressed={position.leafId === leaf.id}
                        onClick={() => choose({groupId: group.id, leafId: leaf.id})}>
                        <span>{leaf.label}</span><span className="scb-count">{count}</span>
                      </button></li>
                    })}
                  </ul>
                </li>
              })}
              {(unclassified > 0 || position.unclassified) && <li><button type="button" className="scb-tree-select" aria-pressed={!!position.unclassified}
                onClick={() => choose({unclassified: true})}>
                <span>待分类</span><span className="scb-count">{unclassified}</span>
              </button></li>}
            </ul>
          </nav>
        </aside>
        <section className="scb-results" aria-label="目录检索结果">
          <header className="scb-results-head">
            <h3>{activePath || '全部量表'}</h3>
            <p className="scb-muted" role="status">{results.length} 条题本版本
              {displayed.length > 0 && ' · ' + (firstResult + 1) + '–' + (firstResult + displayed.length)}
              {includeRelated && position.groupId && ' · 含关联构念'}
            </p>
          </header>
          {displayed.length > 0 ? <div className="scb-records">
            {displayed.map(row => <CatalogRowDetails key={rowId(row)} row={row}
              relatedMatch={!!position.groupId && (position.leafId ? row.leafId !== position.leafId : row.groupId !== position.groupId)}
              runtimeLoading={runtimeLoading} runtimeError={runtimeError}
              onGovernance={runtimeReady && row.governanceAvailable && !row.identityConflict ? () => onOpenGovernance(target(row)) : undefined}
              onPreview={runtimeReady && !row.identityConflict ? () => preview([row]) : undefined}/>)}
          </div> : <p className="scb-empty">{emptyText}</p>}
          {maxPage > 1 && <nav className="scb-pagination" aria-label="目录分页">
            <button type="button" disabled={shownPage === 1} onClick={() => setPage(shownPage - 1)}>上一页</button>
            <span>第 {shownPage} / {maxPage} 页</span>
            <button type="button" disabled={shownPage === maxPage} onClick={() => setPage(shownPage + 1)}>下一页</button>
          </nav>}
        </section>
      </div>
    </div>
  </section>
}
