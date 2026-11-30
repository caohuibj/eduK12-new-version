import { useEffect, useRef, useState } from 'react'
import type { SchoolApi } from './SchoolRecovery'
import './student-development-report.css'

type Group = { runId: string; trackId: string; title: string; band: string; subject: string }
type Metric = { tool: string; metricId: string; label: string } & ({ status: 'SUPPRESSED' } | {
  status: 'AVAILABLE'; valid: number; bins: { lower: number; middle: number; higher: number; missing: number }
})
type Projection = { state: 'SUPPRESSED'; metrics: [] } | {
  state: 'AVAILABLE'; minimum: number; title: string; advice: string; metrics: Metric[]
}

export function StudentDevelopmentGroupReports({ api, organizationId }: { api: SchoolApi; organizationId: string }) {
  const [list, setList] = useState<Group[] | null>(null)
  const [selected, setSelected] = useState('')
  const [report, setReport] = useState<Projection | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef(0)
  const base = '/reports/student-development/' + encodeURIComponent(organizationId) + '/groups'
  useEffect(() => {
    let current = true
    setList(null)
    setReport(null)
    setSelected('')
    setError('')
    setBusy(false)
    void api<{ list: Group[] }>(base).then(result => { if (current) setList(result.list) })
      .catch(() => { if (current) setError('当前群体报告不可访问。') })
    return () => { current = false; request.current++ }
  }, [api, base])
  async function read() {
    const target = list?.find(row => row.trackId === selected)
    if (!target) return
    const token = ++request.current
    setBusy(true)
    setError('')
    setReport(null)
    try {
      const data = await api<Projection>(base + '/' + encodeURIComponent(target.runId) + '/' + encodeURIComponent(target.trackId), 'POST')
      if (request.current === token) setReport(data)
    } catch {
      if (request.current === token) setError('当前群体报告不可访问，或披露条件已变化。')
    } finally { if (request.current === token) setBusy(false) }
  }
  return <section className="hs-panel" aria-label="学生发展群体报告">
    <h2>学生发展群体报告</h2>
    {error && <p role="alert">{error}</p>}
    {list?.length === 0 && <p>暂无关闭且适用的校园活动。</p>}
    {Boolean(list?.length) && <div className="hs-actions">
      <label className="hs-field">活动方案
        <select value={selected} disabled={busy} onChange={event => { setSelected(event.target.value); setReport(null) }}>
          <option value="">选择已关闭的活动方案</option>
          {list?.map(row => <option key={row.trackId} value={row.trackId}>{row.title} · {row.band}</option>)}
        </select>
      </label>
      <button type="button" disabled={!selected || busy} onClick={() => void read()}>{busy ? '正在核对…' : '查看匿名汇总'}</button>
    </div>}
    {report?.state === 'SUPPRESSED' && <p role="status">当前样本和隐私条件不足，结果暂不披露。</p>}
    {report?.state === 'AVAILABLE' && <div className="development-report-card">
      <p>{report.advice}</p>
      <table>
        <caption>{report.title} · 匿名频数</caption>
        <thead><tr><th scope="col">维度</th><th scope="col">较少认同</th><th scope="col">居中</th>
          <th scope="col">较多认同</th><th scope="col">有效</th><th scope="col">缺答</th></tr></thead>
        <tbody>{report.metrics.map(metric => <tr key={metric.tool + ':' + metric.metricId}>
          <th scope="row">{metric.label}</th>
          {metric.status === 'SUPPRESSED' ? <td colSpan={5}>暂不披露</td> : <>
            <td>{metric.bins.lower}</td><td>{metric.bins.middle}</td><td>{metric.bins.higher}</td>
            <td>{metric.valid}</td><td>{metric.bins.missing}</td>
          </>}
        </tr>)}</tbody>
      </table>
    </div>}
  </section>
}
