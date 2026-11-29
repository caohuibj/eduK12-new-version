import { useEffect, useState } from 'react'
import api from '../api/client'
import type { Product } from './toolLicenseFocus'

export type CognitiveFilter = {
  domains: string[]
  constructs: string[]
  suite: string
}

type CountedCategory = { key: string; label: string; count: number }
type Taxonomy = {
  domains: Array<CountedCategory & { constructs: CountedCategory[] }>
  suiteCount: number
  suitePurposes: CountedCategory[]
}

export type LicenseClassification = {
  label: string
  primaryPath: string
  scope: string
  matchReason?: string
}

type Version = {
  name: string
  version: string
  primaryPath: string
  rationale: string
  metrics: string[]
  matched: boolean
}

function useCatalogRead<T>(url: string) {
  const [state, setState] = useState<{ url: string; data?: T; error?: string }>()
  useEffect(() => {
    if (!url) return
    let active = true
    void api.get<T>(url).then(response => {
      if (active) setState({ url, data: response.data })
    }).catch((cause: unknown) => {
      if (active) setState({ url, error: cause instanceof Error ? cause.message : '读取失败，请重新展开重试。' })
    })
    return () => { active = false }
  }, [url])
  return state?.url === url ? state : undefined
}

const toggleKey = (keys: string[], key: string) =>
  keys.includes(key) ? keys.filter(value => value !== key) : [...keys, key]

export function CognitiveLicenseBrowser({ product, filter, disabled, onChange }: {
  product: Product
  filter: CognitiveFilter
  disabled: boolean
  onChange: (filter: CognitiveFilter) => void
}) {
  const [open, setOpen] = useState(false)
  const [complete, setComplete] = useState(false)
  const result = useCatalogRead<Taxonomy>(open ? '/admin/permissions/tool-licenses/taxonomy?' + new URLSearchParams({ product }) : '')
  const taxonomy = result?.data
  const active = filter.domains.length > 0 || Boolean(filter.suite)
  const visible = (category: CountedCategory) => complete || category.count > 0
  const toggleDomain = (key: string) => {
    onChange({
      ...filter,
      domains: toggleKey(filter.domains, key),
      constructs: filter.constructs.filter(construct => !construct.startsWith(key + '.')),
    })
  }
  return <details className="license-category-browser" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>按认知功能浏览{active && !open ? '（已筛选）' : ''}</summary>
    {open && !result && <p role="status">正在读取认知分类…</p>}
    {result?.error && <p role="alert">{result.error}</p>}
    {taxonomy && <fieldset disabled={disabled}>
      <legend className="sr-only">认知分类</legend>
      <label className="license-category-all"><input type="checkbox" checked={complete}
        onChange={event => setComplete(event.target.checked)} />查看完整分类</label>
      <div className="license-category-list">
        {taxonomy.domains.filter(domain => visible(domain) || filter.domains.includes(domain.key)).map(domain =>
          <div key={domain.key}>
            <label><input type="checkbox" checked={filter.domains.includes(domain.key)} onChange={() => toggleDomain(domain.key)} />
              {domain.label} <span>({domain.count})</span></label>
            {filter.domains.includes(domain.key) && <div className="license-category-children" role="group" aria-label={domain.label + '的二级分类'}>
              {domain.count === 0 && <small>本入口暂无该类工具</small>}
              {domain.constructs.filter(construct => visible(construct) || filter.constructs.includes(construct.key)).map(construct =>
                <label key={construct.key}><input type="checkbox" checked={filter.constructs.includes(construct.key)}
                  onChange={() => onChange({ ...filter, constructs: toggleKey(filter.constructs, construct.key) })} />
                  {construct.label} <span>({construct.count})</span></label>)}
            </div>}
          </div>)}
        {(complete || taxonomy.suiteCount > 0 || filter.suite) && <div>
          <label><input type="checkbox" checked={Boolean(filter.suite)}
            onChange={event => onChange({ ...filter, suite: event.target.checked ? 'all' : '' })} />
            综合测量工具 <span>({taxonomy.suiteCount})</span></label>
          {filter.suite && <div className="license-category-children">
            {taxonomy.suiteCount === 0 && <small>本入口暂无该类工具</small>}
            <label>整套用途<select value={filter.suite} onChange={event => onChange({ ...filter, suite: event.target.value })}>
              <option value="all">全部用途</option>
              {taxonomy.suitePurposes.filter(purpose => visible(purpose) || filter.suite === purpose.key).map(purpose =>
                <option key={purpose.key} value={purpose.key}>{purpose.label} ({purpose.count})</option>)}
            </select></label></div>}
        </div>}
        {!complete && !taxonomy.domains.some(visible) && taxonomy.suiteCount === 0 && <p>本入口暂无已分类的认知工具。</p>}
      </div>
    </fieldset>}
  </details>
}

export function CognitiveVersionDetails({ toolKey, filters }: { toolKey: string; filters: URLSearchParams }) {
  const [open, setOpen] = useState(false)
  const params = new URLSearchParams(filters)
  params.set('key', toolKey)
  const result = useCatalogRead<{ versions: Version[] }>(open ? '/admin/permissions/tool-licenses/tool-details?' + params : '')
  const versions = result?.data?.versions
  const partialMatch = versions?.some(version => !version.matched)
  return <details className="license-version-details" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>版本与分类依据</summary>
    {open && !result && <p role="status">正在读取版本…</p>}
    {result?.error && <p role="alert">{result.error}</p>}
    {versions && (versions.length ? <dl>{versions.map((version, index) =>
      <div key={version.version + ':' + index}>
        <dt>{version.name} · {version.version}{version.matched && partialMatch && ' · 符合筛选'}</dt>
        <dd>{version.primaryPath}</dd>
        {version.rationale && <dd>{version.rationale}</dd>}
        {version.metrics.length > 0 && <dd>主要指标：{version.metrics.join('、')}</dd>}
      </div>)}</dl> : <p>本入口暂无可展示的版本。</p>)}
  </details>
}
