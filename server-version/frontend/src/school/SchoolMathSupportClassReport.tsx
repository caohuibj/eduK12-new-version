import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { SchoolApi } from './SchoolRecovery'

type Sharing = { disclosureHash: string; text: string; allowed: boolean }

export function SchoolMathSupportClassSharing({ api, episodeId }: { api: SchoolApi; episodeId: string }) {
  const endpoint = '/math-support/episodes/' + encodeURIComponent(episodeId) + '/class-sharing'
  const [settings, setSettings] = useState<Sharing>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const command = useRef<{ allowed: boolean; key: string } | null>(null)
  useEffect(() => {
    let current = true
    void api<Sharing>(endpoint).then(value => { if (current) setSettings(value) }).catch(cause => {
      if (current) setError(cause instanceof Error ? cause.message : '暂时无法读取班级汇总授权')
    })
    return () => { current = false }
  }, [api, endpoint])

  async function apply() {
    if (!settings || busy) return
    setBusy(true)
    setError('')
    const allowed = !settings.allowed
    if (!command.current || command.current.allowed !== allowed) command.current = { allowed, key: crypto.randomUUID() }
    try {
      const result = await api<{ allowed: boolean }>(endpoint, 'POST', { allowed, disclosureHash: settings.disclosureHash },
        { headers: { 'Idempotency-Key': command.current.key } })
      setSettings({ ...settings, allowed: result.allowed })
      command.current = null
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '授权暂未更新')
    } finally {
      setBusy(false)
    }
  }

  return <section className="hs-math-class-sharing" aria-label="班级汇总授权">
    {error && <p role="alert">{error}</p>}
    {settings ? <>
      <p>{settings.text}</p>
      <p role="status">{settings.allowed ? '已同意纳入班级汇总' : '当前暂未授权'}</p>
      <button type="button" disabled={busy} onClick={() => void apply()}>{settings.allowed ? '撤回授权' : '同意纳入班级汇总'}</button>
    </> : !error && <p role="status">正在读取授权…</p>}
  </section>
}

type ReportOption = {
  toolIdentity: string; label: string; materialBand: string; form: string
  inputMode: 'SELF' | 'POINT_AND_RECORDER'; neutralReadAloud: boolean
}
type ReportFilters = { className: string; options: ReportOption[] }
type Metric =
  { id: string; label: string; state: 'SUPPRESSED' } |
  { id: string; label: string; state: 'READY'; mean: number; validNRange: [number, number]; practice?: { prompt: string; description?: string | null } }
type Report =
  { status: 'SUPPRESSED'; message: string } |
  { status: 'READY'; message: string; metrics: Metric[] }

const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 })
const modeLabel = (mode: ReportOption['inputMode']) => mode === 'SELF' ? '学生自行作答' : '学生指认，由成人记录'

export function SchoolMathSupportClassReport({ api, classId, band, period, bandNames }: {
  api: SchoolApi; classId: string; band: string; period: { from: string; to: string }; bandNames: Record<string, string>
}) {
  const endpoint = '/math-support/classes/' + encodeURIComponent(classId)
  const [filters, setFilters] = useState<ReportFilters>()
  const [toolId, setToolId] = useState('')
  const [materialBand, setMaterialBand] = useState(band)
  const [inputMode, setInputMode] = useState<ReportOption['inputMode']>('SELF')
  const [readAloud, setReadAloud] = useState(false)
  const [from, setFrom] = useState(period.from)
  const [through, setThrough] = useState(period.to)
  const [report, setReport] = useState<Report>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const visibleOptions = filters?.options.filter(option =>
    option.materialBand === materialBand && option.inputMode === inputMode && option.neutralReadAloud === readAloud) ?? []
  useEffect(() => {
    let current = true
    void api<ReportFilters>(endpoint + '/report-options?band=' + encodeURIComponent(band)).then(value => {
      if (current) setFilters(value)
    }).catch(cause => {
      if (current) setError(cause instanceof Error ? cause.message : '暂时无法读取班级范围')
    })
    return () => { current = false }
  }, [api, band, endpoint])

  const clearResult = () => setReport(undefined)
  function updateConditions(apply: () => void) {
    apply()
    setToolId('')
    clearResult()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!toolId || busy) return
    setBusy(true)
    setError('')
    const params = new URLSearchParams({ band, toolIdentity: toolId, dateWindow: from + '/' + through })
    try {
      setReport(await api<Report>(endpoint + '/report?' + params.toString()))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '班级汇总暂时不可用')
    } finally {
      setBusy(false)
    }
  }

  return <section className="hs-math-class-report" aria-label="班级汇总">
    <h3>{filters?.className ?? '班级汇总'}</h3>
    {error && <p role="alert">{error}</p>}
    {filters ? <form onSubmit={event => void submit(event)}>
      <label>材料年段<select value={materialBand} disabled={busy} onChange={event => updateConditions(() => setMaterialBand(event.target.value))}>
        {[...new Set(filters.options.map(option => option.materialBand))].map(item => <option key={item} value={item}>{bandNames[item]}</option>)}
      </select></label>
      <label>作答方式<select value={inputMode} disabled={busy}
        onChange={event => updateConditions(() => setInputMode(event.target.value as ReportOption['inputMode']))}>
        <option value="SELF">{modeLabel('SELF')}</option>
        <option value="POINT_AND_RECORDER">{modeLabel('POINT_AND_RECORDER')}</option>
      </select></label>
      <label>题面朗读<select value={String(readAloud)} disabled={busy} onChange={event => updateConditions(() => setReadAloud(event.target.value === 'true'))}>
        <option value="false">未采用统一朗读</option><option value="true">采用统一朗读</option>
      </select></label>
      <label>任务与卷别<select value={toolId} required disabled={busy} onChange={event => { setToolId(event.target.value); clearResult() }}>
        <option value="">请选择</option>
        {visibleOptions.map(option => <option key={option.toolIdentity} value={option.toolIdentity}>{option.label} · {option.form} 卷</option>)}
      </select></label>
      <label>起始日期<input type="date" value={from} max={through} required disabled={busy}
        onChange={event => { setFrom(event.target.value); clearResult() }} /></label>
      <label>结束日期<input type="date" value={through} min={from} required disabled={busy}
        onChange={event => { setThrough(event.target.value); clearResult() }} /></label>
      <button type="submit" disabled={!toolId || busy}>{busy ? '正在汇总…' : '查看汇总'}</button>
    </form> : !error && <p role="status">正在读取班级范围…</p>}
    {report && <div className="hs-math-class-report-result" role="status">
      {report.status === 'READY' && report.metrics.map(metric => metric.state === 'READY' && <div key={metric.id}>
        <h4>{metric.label}</h4>
        <p>{percent.format(metric.mean)} · 有效人数 {metric.validNRange.join('–')}</p>
        <meter min={0} max={1} value={metric.mean} aria-label={metric.label} />
        {metric.practice && <details>
          <summary>查看同类练习</summary>
          <p>{metric.practice.prompt}</p>
          {metric.practice.description && <p>{metric.practice.description}</p>}
        </details>}
      </div>)}
      <p>{report.message}</p>
    </div>}
  </section>
}
