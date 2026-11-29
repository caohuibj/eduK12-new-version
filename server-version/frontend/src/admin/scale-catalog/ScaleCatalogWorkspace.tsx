import { useEffect, useRef, useState } from 'react'
import { standardRequest, type StandardCatalogIndexRow, type StandardCatalogProduct, type StandardCatalogScopeTarget } from '../../api/surveyStandard'
import StandardEntryAssignmentLinks from '../../pages/admin/StandardEntryAssignmentLinks'
import StandardDelegationPanel, { type StandardDelegationTarget } from '../../pages/admin/StandardDelegationPanel'
import { products } from '../toolLicenseFocus'
import { readScaleCatalogRecords, scaleCatalogRecordId, type ScaleCatalogAssignments, type ScaleCatalogRecord } from './catalog'
import ScaleCatalogBrowser from './ScaleCatalogBrowser'

type Target = { toolKey: string; instrumentVersion: string }
type Props = {
  active: boolean
  actorId: string
  onOpenGovernance: (target: Target & { title: string }) => void
}

type PreviewTarget = StandardCatalogScopeTarget & { title: string; sourceKind?: StandardCatalogIndexRow['sourceKind'] }
type PreviewScope = { targets: readonly PreviewTarget[]; products: readonly StandardCatalogProduct[] }
const keyOf = ({ toolKey, instrumentVersion }: Target) => scaleCatalogRecordId(toolKey, instrumentVersion)
const pageSize = 12

export default function ScaleCatalogWorkspace({ active, actorId, onOpenGovernance }: Props) {
  const [rows, setRows] = useState<StandardCatalogIndexRow[]>([])
  const [reviewed, setReviewed] = useState<readonly ScaleCatalogRecord[] | null>(null)
  const [reviewError, setReviewError] = useState('')
  const [reviewRevision, setReviewRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [scope, setScope] = useState<PreviewScope | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const refresh = () => {
    setLoading(true)
    setError('')
    setRevision(value => value + 1)
  }

  useEffect(() => {
    if (!active || reviewed !== null) return
    let current = true
    setReviewError('')
    standardRequest<ScaleCatalogAssignments>('/catalog/classifications')
      .then(payload => {
        if (current) setReviewed(readScaleCatalogRecords(payload))
      })
      .catch(reason => {
        if (current) setReviewError(reason instanceof Error ? reason.message : '分类备案读取失败')
      })
    return () => { current = false }
  }, [active, reviewed, reviewRevision])

  useEffect(() => {
    if (!active) return
    let current = true
    setLoading(true)
    setError('')
    standardRequest<{list: StandardCatalogIndexRow[]}>('/catalog/index')
      .then(result => {
        if (!Array.isArray(result.list)) throw new Error('目录状态返回不完整')
        if (current) setRows(result.list)
      })
      .catch(reason => {
        if (current) {
          setRows([])
          setError(reason instanceof Error ? reason.message : '目录状态读取失败')
        }
      })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [active, revision])

  useEffect(() => { if (scope) heading.current?.focus() }, [scope])

  function preview(matches: readonly StandardCatalogScopeTarget[], entryFilter: readonly StandardCatalogProduct[]) {
    if (loading || error || !matches.length) return
    const index = new Map(rows.map(row => [keyOf(row), row]))
    const titles = new Map(reviewed?.map(record => [scaleCatalogRecordId(record.key, record.version), record.title]))
    const targets = [...new Map(matches.map(row => [keyOf(row), row])).values()].map(row => ({
      ...row, sourceKind: index.get(keyOf(row))?.sourceKind, title: index.get(keyOf(row))?.title || titles.get(keyOf(row)) || row.toolKey,
    }))
    setScope({ targets, products: entryFilter })
    refresh()
  }

  return <>
    <div hidden={scope !== null}>
      {reviewError ? <p role="alert" className="sys-message sys-error">逐份分类备案读取失败。{reviewError} <button type="button" onClick={() => setReviewRevision(value => value + 1)}>重新读取分类备案</button></p>
        : reviewed === null && <p role="status">正在读取系统管理员分类备案…</p>}
      {reviewed !== null && <ScaleCatalogBrowser reviewedRecords={reviewed} runtimeRows={rows} runtimeLoading={loading} runtimeError={error}
        onRuntimeRetry={refresh} onOpenGovernance={onOpenGovernance} onOpenAuthorizationPreview={preview} />}
    </div>
    {scope && <section className="sys-panel" aria-label="筛选结果授权预览">
      <div className="sys-section-heading"><div>
        <h2 ref={heading} tabIndex={-1}>授权范围预览</h2>
        <p>已固定当前筛选命中的 {scope.targets.length} 份题本版本，包含全部分页。</p>
      </div><button type="button" onClick={() => setScope(null)}>返回筛选结果</button></div>
      {loading ? <p role="status">正在重新核对发布状态和产品入口…</p>
        : error ? <p role="alert">{error} <button type="button" onClick={refresh}>重试读取入口状态</button></p>
        : <CatalogScopeReview scope={scope} rows={rows} actorId={actorId} />}
    </section>}
  </>
}

function CatalogScopeReview({ scope, rows, actorId }: { scope: PreviewScope; rows: StandardCatalogIndexRow[]; actorId: string }) {
  const [product, setProduct] = useState<StandardCatalogProduct>(scope.products[0] ?? 'TRAINING')
  const [page, setPage] = useState(1)
  const [delegation, setDelegation] = useState<StandardDelegationTarget | null>(null)
  if (delegation) return <StandardDelegationPanel key={delegation.combination.id} actorId={actorId}
    initialProduct={delegation.product} combination={delegation.combination} exactEntryOnly onClose={() => setDelegation(null)} />

  const index = new Map(rows.map(row => [keyOf(row), row]))
  const matches = scope.targets.map(target => {
    const row = index.get(keyOf(target))
    const changedSource = row?.sourceKind !== target.sourceKind
    const captured = new Map(target.releases.map(release => [release.id, release.combinationHash]))
    const online = row && !row.identityConflict && !changedSource
      ? row.releases.filter(release => release.state === 'ONLINE' && captured.get(release.id) === release.combinationHash)
      : []
    const eligible = online.filter(release => release.entries.includes(product))
    const reason = !row ? '当前运行目录中未找到此题本版本' : row.identityConflict ? '此工具编码和题本版本对应多个来源，需先核对来源' : changedSource ? '来源已变化，请重新检索核对' : !online.length ? '原筛选范围中没有当前已上线的组合' : '该入口尚未准入或已停用'
    return { target, row, eligible, reason }
  }).sort((a, b) => Number(Boolean(b.eligible.length)) - Number(Boolean(a.eligible.length)))
  const count = matches.filter(match => match.eligible.length).length
  const pages = Math.ceil(matches.length / pageSize)
  return <>
    <label className="system-field">核对产品入口
      <select value={product} onChange={event => { setProduct(event.target.value as StandardCatalogProduct); setPage(1) }}>
        {Object.entries(products).filter(([key]) => !scope.products.length || scope.products.some(entry => entry === key)).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
      </select>
    </label>
    <p role="status">有已准入组合 {count} 份 · 其余 {matches.length - count} 份。接收人资格与已有授权在所选入口核验。</p>
    <ul className="sys-records">
      {matches.slice((page - 1) * pageSize, page * pageSize).map(({ target, row, eligible, reason }) => {
        const { toolKey, instrumentVersion } = target
        const title = row?.title || target.title
        return <li className="sys-record" key={keyOf(target)}>
          <div className="sys-record-body"><strong>{title} · 题本 {instrumentVersion}</strong>
            {!eligible.length && <p>{reason}</p>}
            {eligible.map(release => <div key={release.id}>
              <p>C {release.versions.CONTENT} / P {release.versions.PARAMETERS} / R {release.versions.REPORT}</p>
              <small>组合编号 {release.id}</small>
              {(product === 'SCHOOL' || product === 'TEACHER')
                ? <button type="button" onClick={() => setDelegation({ product, combination: {
                  id: release.id, title, instrumentVersion, contentVersion: release.versions.CONTENT,
                  parametersVersion: release.versions.PARAMETERS, reportVersion: release.versions.REPORT,
                } })}>核对 {products[product]} 固定组合委托</button>
                : <StandardEntryAssignmentLinks toolKey={toolKey} releaseId={release.id} entries={[product]} />}
            </div>)}
          </div>
        </li>
      })}
    </ul>
    {pages > 1 && <nav className="system-pagination" aria-label="授权预览分页"><span>第 {page} / {pages} 页</span><div>
      <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button>
      <button type="button" disabled={page === pages} onClick={() => setPage(page + 1)}>下一页</button>
    </div></nav>}
  </>
}
