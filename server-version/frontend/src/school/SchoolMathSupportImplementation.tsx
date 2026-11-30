import { useEffect, useRef, useState } from 'react'
import type { SchoolApi } from './SchoolRecovery'

type Coverage = { status: 'READY' | 'NOT_ADMINISTERED' | 'SOURCE_ADMISSION_PENDING' }
type Assignment = { role: string; status: string; coverage: Coverage[] }
type Implementation = { report: { title: string; revision: number; delivery: {
  episodeStatus: string; band: string; materialForm: string; periodLabel: string | null;
  coverageIncomplete: boolean | null; assignments: Assignment[]; statusExportAllowed: boolean; canCancel?: boolean; canClose?: boolean
} } }
type Profile = 'STATUS_ONLY' | 'AUTHORIZED_SCORES' | 'AUTHORIZED_RAW'
type ResearchExport = { projectId: string; projectTitle: string; grantId: string; profile: Exclude<Profile, 'STATUS_ONLY'>;
  sources: { scope: string; title: string }[] }
type ExportRequest = { profile: Profile; sourceScope: string[]; projectId?: string; grantId?: string }
type Job = { jobId: string; profile?: Profile; status: 'PROCESSING' | 'READY' | 'FAILED'; download?: { path: string; token: string } }
const cancelReasons = { REQUESTED: '收到取消请求', WRONG_ASSIGNMENT: '任务分配有误',
  SCHEDULE_CHANGED: '时间安排变化', OTHER: '其他原因' } as const
const roles: Record<string, string> = {
  STUDENT: '学生作答', PARENT: '家庭支持与观察', TEACHER_OBSERVER: '教师个案观察', TEACHER_CLASS: '教师课堂自评',
}
const states: Record<string, string> = {
  DRAFT: '草稿', ASSIGNED: '已分配', IN_PROGRESS: '进行中', REPORT_READY: '首份报告已生成',
  FOLLOW_UP: '正在回看', CANCELLED: '已取消', CLOSED: '已结束', INVITED: '待参加', STARTED: '作答中',
  FINAL: '已提交', DECLINED: '已拒绝', REVOKED: '已撤销', EXPIRED: '已过期',
}

export function SchoolMathSupportImplementation({ api, episodeId }: { api: SchoolApi; episodeId: string }) {
  const path = '/math-support/episodes/' + encodeURIComponent(episodeId)
  const [implementation, setImplementation] = useState<Implementation>()
  const [job, setJob] = useState<Job>()
  const [research, setResearch] = useState<ResearchExport[]>()
  const [researchChoice, setResearchChoice] = useState('')
  const [researchSources, setResearchSources] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [reason, setReason] = useState('')
  const finishKeys = useRef(new Map<string, string>())
  const requestKeys = useRef(new Map<string, string>())

  useEffect(() => {
    let current = true
    void api<Implementation>(path + '/report?audience=ADMIN_STATUS').then(value => {
      if (current) setImplementation(value)
    }).catch(cause => { if (current) setError(cause instanceof Error ? cause.message : '档案进度暂时不可用') })
    return () => { current = false }
  }, [api, path])

  useEffect(() => {
    if (job?.status !== 'PROCESSING') return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const jobPath = path + '/export/jobs/' + encodeURIComponent(job.jobId)
    async function check() {
      try {
        const next = await api<Job>(jobPath)
        if (cancelled) return
        if (next.status === 'PROCESSING') timer = setTimeout(() => void check(), 1500)
        else setJob(next)
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : '导出进度暂时不可用')
          setJob(undefined)
        }
      }
    }
    timer = setTimeout(() => void check(), 1000)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [api, job, path])

  async function requestExport(payload: ExportRequest) {
    if (busy || !implementation) return
    setBusy(true)
    setError('')
    const revision = String(implementation.report.revision)
    const identity = JSON.stringify({ payload, revision })
    const requestKey = requestKeys.current.get(identity) ?? crypto.randomUUID()
    requestKeys.current.set(identity, requestKey)
    try {
      const created = await api<Job>(path + '/export', 'POST', payload,
        { headers: { 'Idempotency-Key': requestKey, 'If-Match': revision } })
      const next = await api<Job>(path + '/export/jobs/' + encodeURIComponent(created.jobId))
      setJob(next)
      requestKeys.current.delete(identity)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '暂时无法生成导出文件')
    } finally {
      setBusy(false)
    }
  }

  async function loadResearch() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await api<{ options: ResearchExport[] }>(path + '/research-export-options')
      setResearch(result.options)
      setResearchChoice('')
      setResearchSources([])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '研究导出选项暂不可用')
    } finally {
      setBusy(false)
    }
  }

  async function download() {
    if (busy || !job || job.status !== 'READY') return
    setBusy(true)
    setError('')
    try {
      const result = await api<Job>(path + '/export/jobs/' + encodeURIComponent(job.jobId))
      const attachment = result.download
      if (!attachment || !attachment.path.startsWith('/api/campus/math-support/exports/')) throw new Error('导出文件暂不可用')
      const file = await api<Blob>(attachment.path.slice('/api/campus'.length), 'GET', undefined, {
        responseType: 'blob', headers: { 'X-Export-Download-Token': attachment.token },
      })
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = result.profile === 'AUTHORIZED_RAW' || result.profile === 'AUTHORIZED_SCORES'
        ? '数学学习支持-获准研究资料.zip' : '数学学习支持-实施进度.zip'
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(URL.revokeObjectURL.bind(URL), 1000, url)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '导出文件暂不可用')
    } finally {
      setBusy(false)
    }
  }

  async function finish(mode: 'close' | 'cancel') {
    if (busy || !implementation || (mode === 'cancel' && !reason)) return
    const revision = implementation.report.revision
    const payload = mode === 'cancel' ? { reasonCode: reason } : {}
    const intent = JSON.stringify([mode, revision, payload])
    const key = finishKeys.current.get(intent) ?? crypto.randomUUID()
    finishKeys.current.set(intent, key)
    setBusy(true)
    setError('')
    try {
      await api(path + '/' + mode, 'POST', payload,
        { headers: { 'Idempotency-Key': key, 'If-Match': String(revision) } })
      setImplementation(await api<Implementation>(path + '/report?audience=ADMIN_STATUS'))
      finishKeys.current.delete(intent)
      setJob(undefined)
      setReason('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '档案状态暂未更新')
    } finally {
      setBusy(false)
    }
  }

  const delivery = implementation?.report.delivery
  const selectedResearch = researchChoice !== '' ? research?.[Number(researchChoice)] : undefined
  return <section className="hs-math-implementation" aria-label="档案进度">
    {error && <p role="alert">{error}</p>}
    {delivery ? <>
      <p>{[delivery.periodLabel, delivery.materialForm + ' 卷', states[delivery.episodeStatus]].filter(Boolean).join(' · ')}</p>
      {delivery.coverageIncomplete && <p>本档案有部分计划材料未施测。</p>}
      <ul className="hs-math-implementation-list">
        {delivery.assignments.map((item, i) => <li key={item.role + ':' + i}>
          <strong>{roles[item.role] ?? item.role}</strong>
          <span>{states[item.status] ?? item.status}</span>
          <span>已准备 {item.coverage.filter(slot => slot.status === 'READY').length} 项</span>
        </li>)}
      </ul>
      {delivery.statusExportAllowed && <div className="hs-math-action-buttons">
        <button type="button" disabled={busy || job?.status === 'PROCESSING'} onClick={() => void requestExport({ profile: 'STATUS_ONLY', sourceScope: [] })}>生成进度 ZIP</button>
        {job?.status === 'READY' && <button type="button" disabled={busy} onClick={() => void download()}>{job.profile && job.profile !== 'STATUS_ONLY' ? '下载研究资料 ZIP' : '下载进度 ZIP'}</button>}
      </div>}
      {delivery.statusExportAllowed && <div className="hs-math-case-sharing">
        <button type="button" disabled={busy || job?.status === 'PROCESSING'} onClick={() => void loadResearch()}>查看研究导出选项</button>
        {research?.length === 0 && <p>当前没有完成授权的研究材料。</p>}
        {!!research?.length && <label>研究项目与资料类型
          <select value={researchChoice} onChange={event => {
            setResearchChoice(event.target.value)
            setResearchSources([])
          }}>
            <option value="">请选择</option>
            {research.map((option, index) => <option key={option.grantId + option.profile} value={index}>
              {option.projectTitle} · {option.profile === 'AUTHORIZED_RAW' ? '题项与任务事件' : '量化结果'}
            </option>)}
          </select>
        </label>}
        {selectedResearch && <fieldset>
          <legend>选择本次导出的材料</legend>
          {selectedResearch.sources.map(source => <label key={source.scope}>
            <input type="checkbox" checked={researchSources.includes(source.scope)}
              onChange={event => setResearchSources(current => event.target.checked
                ? [...current, source.scope] : current.filter(value => value !== source.scope))} />
            {source.title}
          </label>)}
          <button type="button" disabled={busy || !researchSources.length || job?.status === 'PROCESSING'} onClick={() => void requestExport({
            projectId: selectedResearch.projectId, grantId: selectedResearch.grantId,
            profile: selectedResearch.profile, sourceScope: [...researchSources].sort(),
          })}>生成研究资料 ZIP</button>
        </fieldset>}
      </div>}
      {(delivery.canClose || delivery.canCancel) && <details key={delivery.episodeStatus}>
        <summary>结束或取消档案</summary>
        <p>操作会停止未完成的个案任务。已交卷的报告仍按原有权限保留。</p>
        {delivery.canClose && <button type="button" disabled={busy} onClick={() => void finish('close')}>结束档案</button>}
        {delivery.canCancel && <form onSubmit={event => { event.preventDefault(); void finish('cancel') }}>
          <label>取消原因<select required value={reason} onChange={event => setReason(event.target.value)}>
            <option value="">请选择</option>
            {Object.entries(cancelReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <button type="submit" disabled={busy || !reason}>确认取消档案</button>
        </form>}
      </details>}
      {job?.status === 'PROCESSING' && <p role="status">正在生成导出文件…</p>}
      {job?.status === 'FAILED' && <p role="alert">导出文件生成失败，请重新生成。</p>}
    </> : !error && <p role="status">正在读取档案进度…</p>}
  </section>
}
