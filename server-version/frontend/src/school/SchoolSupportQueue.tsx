import { useState } from 'react'
import type { SchoolApi } from './SchoolRecovery'
import { StudentDevelopmentReport, type StudentDevelopmentReportView } from './StudentDevelopmentReport'

type Status = 'OPEN' | 'ACKNOWLEDGED' | 'IN_PROGRESS'
type Work = { episodeId: string; status: Status; revision: number; ackDueAt: string | null; contactDueAt: string | null;
  backupNotified: boolean; professionalFollowup: boolean; withdrawalRequested: boolean }
const base = '/student-development/support'
const labels = { OPEN: '待确认', ACKNOWLEDGED: '已确认', IN_PROGRESS: '进行中' }
const format = (value: string | null) => value ? new Date(value).toLocaleString('zh-CN') : null

export default function SchoolSupportQueue({ api, organizationId, reportEnabled = false }: {
  api: SchoolApi; organizationId: string; reportEnabled?: boolean
}) {
  const [rows, setRows] = useState<Work[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [transfer, setTransfer] = useState<string | null>(null)
  const [handoffRef, setHandoffRef] = useState('')
  const [followupEpisode, setFollowupEpisode] = useState('')
  const [report, setReport] = useState<{ executionId: string; report: StudentDevelopmentReportView } | null>(null)
  const refresh = async () => {
    setReport(null)
    setRows(await api<Work[]>(base + '/queue', 'POST', { organizationId }))
  }
  async function run(command: () => Promise<unknown>, refreshAfter = true) {
    if (busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await command()
      if (refreshAfter) {
        setMessage('已记录本次操作。')
        await refresh()
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : '操作未确认，请重新读取。') }
    finally { setBusy(false) }
  }
  function setStatus(row: Work, status: 'ACKNOWLEDGED' | 'IN_PROGRESS' | 'CLOSED' | 'TRANSFERRED',
    confirmation?: 'STUDENT_WITHDREW' | 'SUPPORT_CONFIRMED' | 'HANDOFF_CONFIRMED',
  ) {
    void run(() => api(base + '/cases/' + encodeURIComponent(row.episodeId) + '/transition', 'POST', {
      organizationId, status, expectedRevision: row.revision, requestId: crypto.randomUUID(),
      ...(confirmation ? { confirmation } : {}), ...(status === 'TRANSFERRED' ? { handoffRef: handoffRef.trim() } : {}),
    }))
  }
  return <details className="hs-panel">
    <summary>学生发展联系与支持任务</summary>
    <div className="space-y-3">
      <button type="button" disabled={busy} onClick={() => void run(refresh, false)}>
        {busy ? '正在核对…' : rows ? '刷新联系与支持任务' : '查看本人的联系与支持任务'}
      </button>
      {error && <p role="alert" className="hs-alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {rows?.length === 0 && <p>当前没有分配给本人的待办。</p>}
      {rows?.map(row => <section key={row.episodeId} className="space-y-2 rounded border border-slate-300 p-3">
        <h3>{row.professionalFollowup ? '专业跟进' : '学生主动联系'} · {labels[row.status]}</h3>
        <p className="break-all">个案编号 {row.episodeId}</p>
        <p>确认期限 {format(row.ackDueAt)} · 联系期限 {format(row.contactDueAt)}</p>
        {row.backupNotified && <p>已在备用负责人的工作台列出。</p>}
        {reportEnabled && <button type="button" disabled={busy} onClick={() => {
          setReport(null)
          void run(async () => setReport(await api<{ executionId: string; report: StudentDevelopmentReportView }>('/reports/student-development/' + encodeURIComponent(organizationId)
            + '/cases/' + encodeURIComponent(row.episodeId) + '/professional')), false)
        }}>读取本次专业报告</button>}
        {row.withdrawalRequested ? <div>
          <p>学生已申请取消后续联系。</p>
          <button type="button" disabled={busy} onClick={() => setStatus(row, 'CLOSED', 'STUDENT_WITHDREW')}>确认处理取消申请</button>
        </div> : <div className="flex flex-wrap gap-3">
          {row.status === 'OPEN' && <button type="button" disabled={busy} onClick={() => setStatus(row, 'ACKNOWLEDGED')}>确认接手</button>}
          {row.status === 'ACKNOWLEDGED' && <button type="button" disabled={busy} onClick={() => setStatus(row, 'IN_PROGRESS')}>记录开始联系</button>}
          {row.status === 'IN_PROGRESS' && <>
            <button type="button" disabled={busy} onClick={() => setStatus(row, 'CLOSED', 'SUPPORT_CONFIRMED')}>确认支持完成</button>
            <button type="button" disabled={busy} onClick={() => setStatus(row, 'CLOSED', 'STUDENT_WITHDREW')}>记录学生选择退出</button>
            <button type="button" disabled={busy} onClick={() => { setTransfer(row.episodeId); setHandoffRef('') }}>记录已确认的交接</button>
          </>}
        </div>}
        {!row.withdrawalRequested && transfer === row.episodeId && <div className="space-y-2">
          <label>交接记录编号<input value={handoffRef} maxLength={160} onChange={e => setHandoffRef(e.target.value)} /></label>
          <button type="button" disabled={busy || !handoffRef.trim()} onClick={() => setStatus(row, 'TRANSFERRED', 'HANDOFF_CONFIRMED')}>确认交接</button>
        </div>}
      </section>)}
      {report && <section className="hs-panel" aria-label="本次专业报告">
        <button type="button" onClick={() => setReport(null)}>关闭本次专业报告</button>
        <StudentDevelopmentReport initial={report.report} reauthorizePrint={() => api<StudentDevelopmentReportView>(
          '/reports/student-development/' + encodeURIComponent(organizationId) + '/executions/'
          + encodeURIComponent(report.executionId) + '/professional/print', 'POST')} />
      </section>}
      {rows && <details>
        <summary>启动已获同意的专业跟进</summary>
        <label>已准备的个案编号<input value={followupEpisode} maxLength={160} onChange={event => setFollowupEpisode(event.target.value)} /></label>
        <button type="button" disabled={busy || !followupEpisode.trim()} onClick={() => void run(() => api(base + '/follow-up', 'POST',
          { organizationId, episodeId: followupEpisode.trim(), requestId: crypto.randomUUID() }))}>确认启动跟进</button>
      </details>}
    </div>
  </details>
}
