import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import './student-development-report.css'

export type StudentDevelopmentReportView = {
  header: { title: string; plan: string; version: string; templateVersion: string; band: string; subject: string; audience: string; date: string }
  boundary: string; status: string; notes: string[]; actions: string[]
  units: Array<{ slot: string; title: string; exactVersion: string; form: string; phase: string; sourceRole: string; quality: string; summary: string[]; date?: string;
    metrics: Array<{ metricId: string; label: string; value: number | null; unit: string; numerator: number | null;
      validN: number | null; plannedN: number | null; feedback?: string }> }>
  contact?: { delivered: boolean; withdrawalRequested: boolean; canWithdraw: boolean; contactChannel: string; emergencyChannel: string }
  professionalDetail?: { delivery: string | null; owner: string; backup: string;
    answers: Array<{ slot: string; fields: Array<{ key: string; value: string | number }> }> }
}

const subjects: Record<string, string> = {
  general: '通用', mathematics: '数学', chinese: '语文', english: '英语', physics: '物理', chemistry: '化学',
  biology: '生物', science: '科学', technology: '技术',
}
const audiences: Record<string, string> = {
  STUDENT: '学生', PARENT: '家长', TEACHER: '教师', PROFESSIONAL: '专业人员', RESEARCHER: '研究者',
}
const grades: Record<string, string> = { G46: '四至六年级', G79: '七至九年级', G1012: '十至十二年级' }
const qualityLabels: Record<string, string> = {
  OK: '本次观察', PARTIAL: '部分可用', NOT_ESTIMABLE: '观察不足', PENDING_REVIEW: '待人工复核',
}
const roles: Record<string, string> = {
  student: '学生自评或作答', teacher: '教师观察', parent: '家长观察', school_proctor: '主试记录',
  psychologist_or_authorized_reviewer: '专业记录',
}
const format = (row: StudentDevelopmentReportView['units'][number]['metrics'][number]) => {
  if (row.value === null) return '— 观察不足'
  if (row.unit === 'ratio') return Math.round(100 * row.value) + '%'
  if (row.unit === '1-5') return row.value.toFixed(1)
  if (row.unit === 'pp') return row.value.toFixed(1) + ' 个百分点'
  if (row.unit === 'ms') return Math.round(row.value) + ' 毫秒'
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 4 }).format(row.value)
}

function EvidenceTable({ unit }: { unit: StudentDevelopmentReportView['units'][number] }) {
  if (unit.metrics.length === 0) return null
  return <>
    {unit.metrics.filter(row => ['ratio', '1-5'].includes(row.unit) && row.value !== null && row.validN !== null).map(row =>
      <div key={row.metricId} className="development-report-bar">
        <span>{row.label} {format(row)} · {row.validN} 道有效</span>
        <meter min={row.unit === 'ratio' ? 0 : 1} max={row.unit === 'ratio' ? 1 : 5} value={row.value!}
          aria-label={row.label + ' ' + format(row) + '，' + row.validN + ' 道有效'} />
      </div>)}
    <table>
      <caption>{unit.title}的指标与观察数</caption>
      <thead><tr><th scope="col">指标</th><th scope="col">本次</th><th scope="col">有效／计划</th></tr></thead>
      <tbody>{unit.metrics.map(row => <tr key={row.metricId}>
        <th scope="row">{row.label}{row.feedback && <span className="development-report-feedback">{row.feedback}</span>}</th>
        <td>{format(row)}</td><td>{row.validN === null ? '—' : row.validN + ' / ' + (row.plannedN ?? '—')}</td>
      </tr>)}</tbody>
    </table>
  </>
}

export function StudentDevelopmentReport({ initial, reauthorizePrint, withdrawContact }: {
  initial: StudentDevelopmentReportView
  reauthorizePrint: () => Promise<StudentDevelopmentReportView>
  withdrawContact?: () => Promise<{ withdrawalRequested: boolean }>
}) {
  const [report, setReport] = useState<StudentDevelopmentReportView | null>(initial)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [printing, setPrinting] = useState(false)
  const current = useRef<typeof initial | null>(initial)
  current.current = initial
  useEffect(() => {
    current.current = initial
    setReport(initial)
    setError('')
    setBusy(false)
    return () => { if (current.current === initial) current.current = null }
  }, [initial])
  const name = report?.header.title
  async function print() {
    setBusy(true)
    setError('')
    try {
      const authorized = await reauthorizePrint()
      if (current.current !== initial) return
      flushSync(() => { setReport(authorized); setPrinting(true) })
      document.documentElement.classList.add('printing-development-report')
      try { window.print() }
      finally { document.documentElement.classList.remove('printing-development-report'); setPrinting(false) }
    } catch {
      if (current.current === initial) { setReport(null); setError('当前授权无法打印此报告。请重新读取。') }
    } finally { if (current.current === initial) setBusy(false) }
  }
  async function cancelContact() {
    if (!withdrawContact || !report?.contact || busy) return
    setBusy(true)
    setError('')
    try {
      const receipt = await withdrawContact()
      if (!receipt.withdrawalRequested) throw new Error('Missing withdrawal receipt')
      if (current.current === initial) setReport(previous => previous?.contact
        ? { ...previous, contact: { ...previous.contact, withdrawalRequested: true, canWithdraw: false } } : previous)
    } catch {
      if (current.current === initial) setError('尚未确认取消申请。你可以重试，或直接联系学校负责支持的老师。')
    } finally { if (current.current === initial) setBusy(false) }
  }
  return <div className="development-report-host">
    {error && <p role="alert">{error}</p>}
    {report && <article className={printing ? 'development-report development-report--printing' : 'development-report'} aria-label={name}>
      <header>
        <h3>{report.header.title}</h3>
        <p>试测版 · {audiences[report.header.audience]} · {grades[report.header.band]} · {subjects[report.header.subject]}</p>
        <p>{new Date(report.header.date).toLocaleDateString('zh-CN')} · 方案 {report.header.version} · 报告 {report.header.templateVersion}</p>
        <p>{report.boundary}</p>
      </header>
      {report.status === 'PENDING_REVIEW' && <p role="status">作品已提交，待人工复核。</p>}
      {report.notes.map(note => <p key={note}>{note}</p>)}
      {report.contact && <section className="development-report-card" aria-label="学校支持">
        <h4>学校支持</h4>
        {report.contact.withdrawalRequested ? <p>学校已收到取消申请。</p>
          : report.contact.delivered ? <p>已记录你的联系意愿。你也可以直接联系学校负责支持的老师。</p> : null}
        <p>{report.contact.contactChannel}</p>
        <p>如果现在感到很不安全或有紧急危险，请立即告诉身边可信任的成年人，并联系{report.contact.emergencyChannel}。</p>
        {withdrawContact && report.contact.canWithdraw &&
          <button type="button" className="development-no-print" onClick={() => void cancelContact()} disabled={busy}>申请取消后续联系</button>}
      </section>}
      <div className="development-report-units">
        {report.units.filter(unit => unit.metrics.length || unit.summary.length).map(unit => <section className="development-report-card" key={unit.slot}>
          <h4>{unit.title}</h4>
          <p>{roles[unit.sourceRole]} · {qualityLabels[unit.quality] ?? unit.quality}
            {unit.form !== 'fixed' ? ' · ' + unit.form + ' 卷' : ''}</p>
          {unit.date && <p>{new Date(unit.date).toLocaleDateString('zh-CN')}</p>}
          {unit.summary.map(summary => <p key={summary}>{summary}</p>)}
          <EvidenceTable unit={unit} />
          {(report.header.audience === 'PROFESSIONAL' || report.header.audience === 'RESEARCHER') && <p className="development-report-identity">{unit.exactVersion}</p>}
        </section>)}
      </div>
      {report.actions.length > 0 && <section className="development-report-card">
        <h4>可选支持行动</h4><ul>{report.actions.map(action => <li key={action}>{action}</li>)}</ul>
      </section>}
      {report.professionalDetail && <section className="development-report-card">
        <h4>专业人员授权明细</h4>
        {report.professionalDetail.delivery && <p>联系状态 {report.professionalDetail.delivery}</p>}
        {report.professionalDetail.answers.map(unit => <dl key={unit.slot}>
          {unit.fields.map(field => <div key={field.key}><dt>{field.key}</dt><dd>{field.value}</dd></div>)}
        </dl>)}
      </section>}
      <button className="development-no-print" type="button" onClick={() => void print()} disabled={busy}>打印／保存 PDF</button>
    </article>}
  </div>
}
