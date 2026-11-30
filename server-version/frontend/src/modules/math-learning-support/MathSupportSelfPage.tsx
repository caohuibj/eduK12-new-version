import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import apiClient from '../../api/client'
import { useAuth } from '../../contexts/AuthContext'
import { ProductPage, ProductStatus, PageHeader } from '../../components/product-ui'
import { deferredPage } from '../../components/page-loading/deferredPage'
import { createEducationWholeV2Client } from '../composite/whole-v2.client'
import { mathSupportSelfPath } from './MathSupportSelfEntry'

const Runner = deferredPage(() => import('../../components/WholeCompositeV2Runner'))
type Choice = {
  grantId: string; band: string; courseTitle?: string; status: 'INVITED' | 'STARTED' | 'FINAL';
  runId?: string; attemptId?: string; canStart: boolean;
  notice: { title: string; detail: string; sourceAccess: string; retentionDays: number; retentionNotice: string; disclosureHash: string }
}
type SelfReport = { status: 'PENDING' } | { status: 'READY'; report: { title: string; cards: { text: string }[] };
  respondent?: string; course?: string;
  actionCards?: { key: string; title: string; steps: string[] }[] }
type SharedSelfReport = { id: string; respondent: string; course: string; band: string }
type TrainerShare = { trainer: string; course: string; text: string; disclosureHash: string; revision: number; allowed: boolean }
const bands: Record<string, string> = { K: '学前', P1: '小学一至二年级', P2: '小学三至四年级',
  P3: '小学五至六年级', J: '初中', H: '高中' }

async function selfApi<T>(path: string, method = 'GET', payload?: unknown, options?: { headers?: Record<string, string> }): Promise<T> {
  let response
  if (method === 'GET') response = await apiClient.get<T>(path, options)
  else if (method === 'PUT') response = await apiClient.put<T>(path, payload, options)
  else if (method === 'DELETE') response = await apiClient.delete<T>(path, options)
  else response = await apiClient.post<T>(path, payload, options)
  if (response.code !== 0 || response.data === undefined) throw new Error(response.message || '自评暂时不可用。')
  return response.data
}

export default function MathSupportSelfPage({ realm }: { realm: 'teacher' | 'training' }) {
  const path = mathSupportSelfPath(realm)
  const { user } = useAuth()
  const [choices, setChoices] = useState<Choice[]>()
  const [active, setActive] = useState<{ attemptId: string; runId: string }>()
  const [report, setReport] = useState<SelfReport>()
  const [openedReport, setOpenedReport] = useState<{ id: string; received: boolean }>()
  const [sharedReports, setSharedReports] = useState<SharedSelfReport[]>([])
  const [trainerShare, setTrainerShare] = useState<TrainerShare>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const keys = useRef(new Map<string, string>())
  const client = useMemo(() => active && createEducationWholeV2Client(selfApi,
    path + '/composite-attempts/' + encodeURIComponent(active.attemptId), { cacheTemplate: false }), [path, active])
  const refresh = useCallback(() => selfApi<{ options: Choice[] }>(path), [path])

  useEffect(() => {
    let current = true
    void refresh().then(result => { if (current) setChoices(result.options) })
      .catch(cause => { if (current) setError(cause instanceof Error ? cause.message : '自评暂时不可用。') })
    return () => { current = false }
  }, [refresh])

  useEffect(() => {
    if (realm !== 'training' || user?.role !== 'TEACHER') return
    let current = true
    void selfApi<{ reports: SharedSelfReport[] }>(path + '/trainer-reports').then(result => {
      if (current) setSharedReports(result.reports)
    }).catch(() => { if (current) setSharedReports([]) })
    return () => { current = false }
  }, [path, realm, user?.role])

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作未完成，请重试。')
    } finally {
      setBusy(false)
    }
  }

  function viewReport(id: string, received = false) {
    return run(async () => {
      setOpenedReport({ id, received })
      setReport(undefined)
      setTrainerShare(undefined)
      const reportPath = received ? '/trainer-reports/' + encodeURIComponent(id) : '/runs/' + encodeURIComponent(id) + '/report'
      const result = await selfApi<SelfReport>(path + reportPath)
      setReport(result)
      if (realm === 'training' && !received && result.status === 'READY') {
        const share = await selfApi<TrainerShare>(path + '/runs/' + encodeURIComponent(id) + '/trainer-sharing').catch(() => undefined)
        setTrainerShare(share)
      }
      if (!received) setChoices((await refresh()).options)
    })
  }

  function decideSharing() {
    if (!openedReport || !trainerShare) return
    const { disclosureHash, revision, allowed } = trainerShare
    const pathKey = 'sharing:' + openedReport.id + ':' + revision + ':' + !allowed
    const key = keys.current.get(pathKey) ?? crypto.randomUUID()
    keys.current.set(pathKey, key)
    void run(async () => {
      const result = await selfApi<{ allowed: boolean; revision: number }>(
        path + '/runs/' + encodeURIComponent(openedReport.id) + '/trainer-sharing', 'POST',
        { disclosureHash, revision, allowed: !allowed }, { headers: { 'Idempotency-Key': key } })
      setTrainerShare({ ...trainerShare, ...result })
      keys.current.delete(pathKey)
    })
  }

  function begin(choice: Choice) {
    return run(async () => {
      if (choice.status === 'STARTED' && choice.runId && choice.attemptId) {
        setActive({ runId: choice.runId, attemptId: choice.attemptId })
        return
      }
      const key = keys.current.get(choice.grantId) ?? crypto.randomUUID()
      keys.current.set(choice.grantId, key)
      const result = await selfApi<{ runId: string; attemptId: string }>(path + '/start', 'POST',
        { grantId: choice.grantId, accepted: true, disclosureHash: choice.notice.disclosureHash }, { headers: { 'Idempotency-Key': key } })
      setActive(result)
    })
  }

  if (active && client) return <Runner attemptId={active.attemptId} title="我的数学教学支持自评" client={client}
    onExit={() => { setActive(undefined); void run(async () => setChoices((await refresh()).options)) }}
    onCompleted={() => { setActive(undefined); void viewReport(active.runId) }} />

  return <ProductPage width="assessment">
    <PageHeader title={report?.status === 'READY' ? report.report.title : '我的数学教学支持自评'} />
    {error && <ProductStatus kind="error" title="暂时无法打开" announce="assertive">{error}</ProductStatus>}
    {!choices && !error && <p role="status">正在读取自评任务…</p>}
    {openedReport && <button type="button" className="btn-secondary" disabled={busy}
      onClick={() => { setOpenedReport(undefined); setReport(undefined); setTrainerShare(undefined) }}>返回自评任务</button>}
    {openedReport && report?.status === 'PENDING' && <div>
      <p role="status">正在生成反馈。</p>
      <button type="button" className="btn-secondary" onClick={() => void viewReport(openedReport.id, openedReport.received)} disabled={busy}>刷新反馈</button>
    </div>}
    {report?.status === 'READY' && <div className="space-y-3">
      {report.respondent && <p>{[report.respondent, report.course].filter(Boolean).join(' · ')}</p>}
      {report.report.cards.map((card, index) => <article className="rounded-lg border border-slate-200 p-4" key={index}><p>{card.text}</p></article>)}
      {report.actionCards?.map(action => <details className="rounded-lg border border-slate-200 p-4" key={action.key}>
        <summary>{action.title}</summary><ol>{action.steps.map(step => <li key={step}>{step}</li>)}</ol>
      </details>)}
    </div>}
    {trainerShare && <section className="space-y-2 rounded-lg border border-slate-200 p-4" aria-label="分享给培训师">
      <h2>分享给培训师</h2>
      <p>{trainerShare.course} · {trainerShare.trainer}</p>
      <p>{trainerShare.text}</p>
      <button type="button" className="btn-secondary" disabled={busy} onClick={decideSharing}>
        {trainerShare.allowed ? '撤回分享' : '同意分享这份报告'}
      </button>
    </section>}
    {!openedReport && sharedReports.length > 0 && <section className="space-y-2" aria-label="已分享的自评">
      <h2>已分享的自评</h2>
      {sharedReports.map(shared => <article key={shared.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-4">
        <p>{[shared.respondent, shared.course, bands[shared.band]].filter(Boolean).join(' · ')}</p>
        <button type="button" className="btn-secondary" disabled={busy}
          onClick={() => void viewReport(shared.id, true)}>查看报告</button>
      </article>)}
    </section>}
    {!openedReport && choices?.length === 0 && <p>目前没有可参加的数学教学支持自评。</p>}
    {!openedReport && choices?.map(choice => <article className="space-y-3 rounded-lg border border-slate-200 p-4" key={choice.grantId}>
      <h2>{[bands[choice.band], choice.courseTitle].filter(Boolean).join(' · ')}</h2>
      {choice.status === 'INVITED' && <>
        <p>{choice.notice.detail}</p><p>{choice.notice.sourceAccess}</p>
        <p>保留期限 {choice.notice.retentionDays} 天。{choice.notice.retentionNotice}</p>
      </>}
      {choice.status === 'FINAL' && choice.runId
        ? <button type="button" className="btn-primary" disabled={busy} onClick={() => void viewReport(choice.runId!)}>查看我的记录</button>
        : <button type="button" className="btn-primary" disabled={busy || !choice.canStart} onClick={() => void begin(choice)}>
          {choice.status === 'STARTED' ? '继续作答' : '我已阅读，同意开始'}
        </button>}
    </article>)}
  </ProductPage>
}
