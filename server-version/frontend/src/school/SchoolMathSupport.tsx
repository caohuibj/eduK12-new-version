import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, BookOpen, ClipboardList } from 'lucide-react'
import { deferredPage } from '../components/page-loading/deferredPage'
import { createEducationWholeV2Client } from '../modules/composite/whole-v2.client'
import { SchoolMathSupportClassReport, SchoolMathSupportClassSharing } from './SchoolMathSupportClassReport'
import { SchoolMathSupportRetest } from './SchoolMathSupportRetest'
import { SchoolMathSupportImplementation } from './SchoolMathSupportImplementation'
import { SchoolMathSupportCaseSharing } from './SchoolMathSupportCaseSharing'
import { SchoolMathSupportResearchConsent } from './SchoolMathSupportResearchConsent'
import { SchoolMathSupportActions, type MathSupportActionCard } from './SchoolMathSupportActions'
import type { SchoolApi } from './SchoolRecovery'
import './school-math-support.css'

const Runner = deferredPage(() => import('../components/WholeCompositeV2Runner'))
type TaskScope = { id: string; subjectLabel?: string } & (
  { role: 'STUDENT' | 'PARENT' | 'TEACHER_OBSERVER'; episodeId: string } |
  { role: 'TEACHER_CLASS'; classContextId: string }
)
type TaskStatus = 'INVITED' | 'STARTED' | 'FINAL'
type Assignment = TaskScope & { status: TaskStatus; band: string; assignedAt: string }
type GuardianCase = { episodeId: string; studentName: string; band: string; accepted: boolean }
type Notice = { title: string; detail: string; sourceAccess: string; retentionNotice: string; retentionDays: number; disclosureHash: string }
type Detail = TaskScope & { status: TaskStatus; attemptId: string | null; notice: Notice;
  retestUse?: 'MEASUREMENT' | 'PRACTICE'; episodeStatus?: string; waitingForGuardian: boolean; consentAccepted: boolean; canViewImplementation?: boolean; classId?: string; band?: string; period?: { from: string; to: string } }
type Report = { status: 'PENDING' } | { status: 'READY'; actionCards?: MathSupportActionCard[]; ownEvidenceRefs?: string[]; report: {
  title: string; revision: number
  sourceRefs?: Array<{ finalId: string }>
  cards: Array<{ type: 'task' | 'self' | 'observer' | 'action' | 'scope' | 'source_status'; text: string }>
} }

const bandNames: Record<string, string> = { K: '学前', P1: '小学一至二年级', P2: '小学三至四年级', P3: '小学五至六年级', J: '初中', H: '高中' }
const taskNames = { STUDENT: '我的数学学习活动', PARENT: '家庭数学学习支持', TEACHER_OBSERVER: '学生数学学习观察', TEACHER_CLASS: '我的班级数学教学支持' }
const audiences = { STUDENT: 'STUDENT', PARENT: 'PARENT', TEACHER_OBSERVER: 'TEACHER_CASE' } as const
const statusNames = { INVITED: '待参加', STARTED: '进行中', FINAL: '已完成' }
const apiPath = '/math-support'

const taskPath = (task: TaskScope) => (task.role === 'TEACHER_CLASS' ? '/class-contexts/' : '/roles/') + encodeURIComponent(task.id)

function ParticipationNotice({ notice }: { notice: Notice }) {
  return <div className="hs-math-notice">
    <h3>参与说明</h3>
    <p>{notice.detail}</p>
    <p>{notice.sourceAccess}</p>
    <p>保留期限 {notice.retentionDays} 天。{notice.retentionNotice}</p>
  </div>
}

export default function SchoolMathSupport({ api }: { api: SchoolApi }) {
  const [work, setWork] = useState<{ assignments: Assignment[]; guardianCases: GuardianCase[] }>()
  const [detail, setDetail] = useState<Detail>()
  const [guardian, setGuardian] = useState<{ episodeId: string; name: string; notice: Notice }>()
  const [report, setReport] = useState<Report>()
  const [shareEpisodeId, setShareEpisodeId] = useState<string>()
  const [caseSharingEpisodeId, setCaseSharingEpisodeId] = useState<string>()
  const [showClassReport, setShowClassReport] = useState(false)
  const [showImplementation, setShowImplementation] = useState(false)
  const [showRetest, setShowRetest] = useState(false)
  const [attemptId, setAttemptId] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const commandKeys = useRef(new Map<string, string>())
  const client = useMemo(() => attemptId && createEducationWholeV2Client(api,
    apiPath + '/composite-attempts/' + encodeURIComponent(attemptId), { schoolLearningSteps: true, cacheTemplate: false, idempotentLearningSteps: true }), [api, attemptId])
  const load = useCallback(() => api<{ assignments: Assignment[]; guardianCases: GuardianCase[] }>(apiPath + '/my-work'), [api])
  useEffect(() => {
    let current = true
    void load().then(result => { if (current) setWork(result) }).catch(cause => {
      if (current) setError(cause instanceof Error ? cause.message : '数学学习支持暂不可用')
    })
    return () => { current = false }
  }, [load])

  async function act(operation: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await operation()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作暂未完成，请重试')
    } finally {
      setBusy(false)
    }
  }

  async function command<T>(path: string, payload: Record<string, unknown>) {
    const key = path + JSON.stringify(payload)
    const value = commandKeys.current.get(key) ?? crypto.randomUUID()
    commandKeys.current.set(key, value)
    return api<T>(apiPath + path, 'POST', payload, { headers: { 'Idempotency-Key': value } })
  }

  const refreshRole = useCallback(async (task: TaskScope) => {
    const next = await api<Detail>(apiPath + taskPath(task))
    setDetail(next)
    return next
  }, [api])
  const loadReport = useCallback(async (role: Detail, revision?: number) => {
    const path = role.role === 'TEACHER_CLASS' ? taskPath(role) + '/report'
      : '/episodes/' + encodeURIComponent(role.episodeId) + '/report?audience=' + audiences[role.role]
    const exact = revision ? (path.includes('?') ? '&' : '?') + 'revision=' + revision : ''
    try {
      setReport(await api<Report>(apiPath + path + exact))
    } catch (cause) {
      setReport(undefined)
      throw cause
    }
  }, [api])
  const close = async () => {
    setDetail(undefined)
    setGuardian(undefined)
    setReport(undefined)
    setShowClassReport(false)
    setShowImplementation(false)
    setShowRetest(false)
    setShareEpisodeId(undefined)
    setCaseSharingEpisodeId(undefined)
    setAttemptId(undefined)
    setWork(await load())
  }

  const completeAttempt = useCallback(() => {
    setAttemptId(undefined)
    if (detail) {
      void refreshRole(detail).then(loadReport).catch(cause => { setError(cause instanceof Error ? cause.message : '记录暂不可用') })
    }
  }, [detail, refreshRole, loadReport])

  if (attemptId && client) {
    return <Runner attemptId={attemptId} title={detail ? taskNames[detail.role] : '数学学习支持'} client={client}
      onExit={() => {
        setAttemptId(undefined)
        if (detail) void act(async () => { await refreshRole(detail) })
      }} onCompleted={completeAttempt} />
  }

  return <section className="hs-panel hs-math-support" aria-label="数学学习支持">
    {(detail || guardian || report || shareEpisodeId || caseSharingEpisodeId) && <button type="button" className="hs-math-back" onClick={() => void act(close)} disabled={busy}>
      <ArrowLeft size={17} aria-hidden="true" /> 返回任务列表
    </button>}
    <h2>{caseSharingEpisodeId ? '报告分享授权' : shareEpisodeId ? '班级汇总授权' : showClassReport ? '班级汇总' : showImplementation ? '档案进度' : report?.status === 'READY' ? report.report.title : guardian ? '监护人确认' : detail ? taskNames[detail.role] : '数学学习支持'}</h2>
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">正在处理…</p>}

    {detail?.subjectLabel && !report && !showClassReport && !showImplementation && !shareEpisodeId && <p>{detail.subjectLabel}</p>}
    {detail?.role === 'TEACHER_CLASS' && detail.classId && !showClassReport &&
      <button type="button" onClick={() => setShowClassReport(true)}>查看班级汇总</button>}
    {detail?.role === 'TEACHER_OBSERVER' && detail.canViewImplementation && !showImplementation &&
      <button type="button" onClick={() => setShowImplementation(true)}>查看档案进度</button>}
    {caseSharingEpisodeId ? <>
      <SchoolMathSupportCaseSharing api={api} episodeId={caseSharingEpisodeId} />
      <SchoolMathSupportResearchConsent api={api} episodeId={caseSharingEpisodeId} compact />
    </> :
      shareEpisodeId ? <SchoolMathSupportClassSharing api={api} episodeId={shareEpisodeId} /> :
      showImplementation && detail?.role === 'TEACHER_OBSERVER' ? <SchoolMathSupportImplementation api={api} episodeId={detail.episodeId} /> :
      showClassReport && detail?.classId && detail.band && detail.period ? <SchoolMathSupportClassReport
        api={api} classId={detail.classId} band={detail.band} period={detail.period} bandNames={bandNames} /> :
      report?.status === 'READY' ? <div className="hs-math-report">
      {detail && (detail.role === 'PARENT' || detail.role === 'TEACHER_OBSERVER') && report.report.revision > 1 &&
        <div className="hs-math-action-buttons">
          <p>报告修订 {report.report.revision}</p>
          <button type="button" onClick={() => void act(() => loadReport(detail, 1))}>查看本人原始版</button>
          <button type="button" onClick={() => void act(() => loadReport(detail))}>查看最新修订</button>
        </div>}
      {detail && (detail.role === 'PARENT' || detail.role === 'TEACHER_OBSERVER') && report.report.revision === 1 &&
        <button type="button" onClick={() => void act(() => loadReport(detail))}>刷新报告</button>}
      {report.report.cards.map((card, index) => <article key={index} className={'hs-math-report-' + card.type}><p>{card.text}</p></article>)}
      {detail && detail.role !== 'TEACHER_CLASS' && report.actionCards && <SchoolMathSupportActions
        key={detail.episodeId + ':' + detail.role} api={api} episodeId={detail.episodeId}
        ownerRole={detail.role === 'TEACHER_OBSERVER' ? 'TEACHER' : detail.role} suggestions={report.actionCards}
        evidenceRefs={[...new Set(report.ownEvidenceRefs ?? report.report.sourceRefs?.map(ref => ref.finalId) ?? [])]} />}
      {detail?.role === 'STUDENT' && detail.retestUse && <>
        <button type="button" aria-expanded={showRetest} onClick={() => setShowRetest(value => !value)}>
          {showRetest ? '收起两次记录' : '查看两次施测记录'}
        </button>
        {showRetest && <SchoolMathSupportRetest api={api} episodeId={detail.episodeId} />}
      </>}
      {detail && (detail.role === 'STUDENT' || detail.role === 'PARENT') && detail.episodeStatus !== 'CANCELLED' &&
        <button type="button" onClick={() => setCaseSharingEpisodeId(detail.episodeId)}>管理报告分享授权</button>}
      {detail?.role === 'TEACHER_OBSERVER' && <SchoolMathSupportResearchConsent api={api} episodeId={detail.episodeId} compact />}
      {detail?.role === 'STUDENT' && detail.episodeStatus !== 'CANCELLED' && detail.retestUse !== 'PRACTICE' && Boolean(report.actionCards) &&
        <button type="button" onClick={() => setShareEpisodeId(detail.episodeId)}>管理班级汇总授权</button>}
    </div> : guardian ? <div>
      <h3>{guardian.name}</h3>
      <ParticipationNotice notice={guardian.notice} />
      <button type="button" disabled={busy} onClick={() => void act(async () => {
        await command('/episodes/' + encodeURIComponent(guardian.episodeId) + '/guardian-consent',
          { disclosureHash: guardian.notice.disclosureHash, accepted: true })
        await close()
      })}>我已阅读，同意孩子参加</button>
    </div> : detail ? <div>
      {detail.status === 'FINAL' ?
        <button type="button" disabled={busy} onClick={() => void act(() => loadReport(detail))}>查看我的记录</button> : <>
        {!detail.consentAccepted && <>
          <ParticipationNotice notice={detail.notice} />
          <button type="button" disabled={busy} onClick={() => void act(async () => {
            await command(taskPath(detail) + '/consent',
              { disclosureHash: detail.notice.disclosureHash, accepted: true })
            await refreshRole(detail)
          })}>我已阅读，同意参加</button>
        </>}
        {detail.waitingForGuardian ? <div className="hs-math-wait">
          <p>等待监护人确认参与说明。</p>
          <button type="button" disabled={busy} onClick={() => void act(async () => { await refreshRole(detail) })}>刷新确认状态</button>
        </div> : detail.consentAccepted && <button type="button" disabled={busy} onClick={() => void act(async () => {
          const result = await command<{ attemptId: string }>(taskPath(detail) + '/start', {})
          setAttemptId(result.attemptId)
        })}>{detail.status === 'STARTED' ? '继续作答' : '开始作答'}</button>}
      </>}
      {report?.status === 'PENDING' && <p role="status">学习记录正在汇总，请稍后刷新。</p>}
    </div> : work ? <>
      {!work.assignments.length && !work.guardianCases.length && <p>目前没有数学学习支持任务。</p>}
      <div className="hs-math-list">
        {work.assignments.map(item => <article key={item.id}>
          <ClipboardList size={21} aria-hidden="true" />
          <div><h3>{taskNames[item.role]}</h3><p>{[item.subjectLabel, bandNames[item.band], statusNames[item.status]].filter(Boolean).join(' · ')}</p></div>
          <button type="button" disabled={busy} onClick={() => void act(async () => {
            const next = await refreshRole(item)
            if (next.status === 'FINAL') await loadReport(next)
          })}>{item.status === 'FINAL' ? '查看记录' : '查看任务'}</button>
        </article>)}
        {work.guardianCases.map(item => <article key={item.episodeId}>
          <BookOpen size={21} aria-hidden="true" />
          <div><h3>{item.studentName}的参与说明</h3><p>{bandNames[item.band]} · {item.accepted ? '已确认' : '待监护人确认'}</p></div>
          {!item.accepted && <button type="button" disabled={busy} onClick={() => void act(async () => {
            const notice = await api<Notice>(apiPath + '/episodes/' + encodeURIComponent(item.episodeId) + '/guardian-notice')
            setGuardian({ episodeId: item.episodeId, name: item.studentName, notice })
          })}>阅读说明</button>}
          {item.accepted && <div className="hs-math-action-buttons">
            <button type="button" disabled={busy} onClick={() => setCaseSharingEpisodeId(item.episodeId)}>管理报告分享授权</button>
            <button type="button" disabled={busy} onClick={() => setShareEpisodeId(item.episodeId)}>管理班级汇总授权</button>
          </div>}
        </article>)}
      </div>
    </> : !error && <p role="status">正在读取任务…</p>}
  </section>
}
