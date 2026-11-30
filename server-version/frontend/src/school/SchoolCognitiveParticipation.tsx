import { useEffect, useRef, useState } from 'react'
import type { SchoolApi } from './SchoolRecovery'

type Role = 'STUDENT' | 'GUARDIAN'
type Decision = 'ACCEPT' | 'DECLINE' | 'WITHDRAW'
type Status = 'PENDING' | 'ACCEPTED' | 'WITHDRAWN'
interface Participation {
  organizationId: string
  activityId: string
  runId: string
  executionId: string
  activityTitle: string
  runTitle: string
  subjectLabel: string | null
  role: Role
  status: Status
  canAccept: boolean
  canWithdraw: boolean
  consentVersion: string
}
type Page = { items: Participation[]; nextCursor?: string | null }
const consentVersion = 'cognitive-ability-school-participation-v1'

export function SchoolCognitiveParticipation({ api, role }: { api: SchoolApi; role: Role }) {
  const [items, setItems] = useState<Participation[]>([])
  const [revision, setRevision] = useState(0)
  const [cursor, setCursor] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmation, setConfirmation] = useState<{ id: string; decision: 'WITHDRAW' | 'DECLINE' } | null>(null)
  const active = useRef(false)
  const submitting = useRef(false)

  useEffect(() => {
    let current = true
    active.current = true
    setError('')
    setConfirmation(null)
    setItems([])
    setCursor(null)
    void api<Page>('/cognitive-ability/participation').then(page => {
      if (!current) return
      setItems(page.items.filter(item => item.role === role && item.consentVersion === consentVersion))
      setCursor(page.nextCursor ?? null)
    }).catch(() => { if (current) setError('暂时无法读取测评参与确认。') })
    return () => { current = false; active.current = false }
  }, [api, role, revision])

  async function more() {
    if (!cursor || submitting.current) return
    submitting.current = true
    setBusy(true)
    try {
      const page = await api<Page>('/cognitive-ability/participation?after=' + encodeURIComponent(cursor))
      if (active.current) {
        setItems(rows => [...rows, ...page.items.filter(item => item.role === role && item.consentVersion === consentVersion)])
        setCursor(page.nextCursor ?? null)
      }
    } catch {
      if (active.current) setError('暂时无法读取后续任务。')
    } finally {
      submitting.current = false
      if (active.current) setBusy(false)
    }
  }

  async function decide(item: Participation, action: Decision) {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    setError('')
    const [org, activity, run, execution] = [item.organizationId, item.activityId, item.runId, item.executionId].map(encodeURIComponent)
    try {
      const result = await api<{ status: Status }>(
        `/organizations/${org}/activities/${activity}/runs/${run}/executions/${execution}/cognitive-ability/participation`,
        'POST', { action, consentVersion },
      )
      if (active.current) {
        setConfirmation(null)
        setItems(rows => rows.map(row => row.executionId === item.executionId
          ? { ...row, status: result.status, canAccept: false, canWithdraw: result.status === 'ACCEPTED' } : row))
      }
    } catch {
      if (active.current) {
        setItems([])
        setError('选择结果尚未确认，请重新读取当前状态。')
      }
    } finally {
      submitting.current = false
      if (active.current) setBusy(false)
    }
  }

  if (!error && !cursor && items.length === 0) return null
  return <section className="hs-panel" aria-label="认知测评参与确认">
    <h2>认知测评参与确认</h2>
    {error && <div role="alert">{error} <button type="button" disabled={busy}
      onClick={() => setRevision(n => n + 1)}>重新读取</button></div>}
    {items.length > 0 && <p>{role === 'STUDENT' ? '你可以自己决定是否参加。' : '请为所列孩子确认是否同意参加。'}
      本次选择仅用于这次认知测评，由负责本次施测的团队核验。开始后也可以撤回同意。</p>}
    {items.map(item => <article key={item.executionId} className="hs-task-card">
      <div className="hs-task-copy">
        <p>{item.activityTitle}{item.subjectLabel && role === 'GUARDIAN' ? ' · ' + item.subjectLabel : ''}</p>
        <h3>{item.runTitle}</h3>
        <p role="status">{{ PENDING: '待确认', ACCEPTED: '已同意', WITHDRAWN: '已停止参与' }[item.status]}</p>
        {confirmation?.id === item.executionId ? <div>
          <p>确认后，这次任务将停止参与。</p>
          <button type="button" disabled={busy} onClick={() => void decide(item, confirmation.decision)}>
            {confirmation.decision === 'WITHDRAW' ? '确认撤回' : '确认不参加'}</button>
          <button type="button" disabled={busy} onClick={() => setConfirmation(null)}>返回</button>
        </div> : <div className="hs-actions">
          {item.status === 'PENDING' && item.canAccept && <>
            <button type="button" disabled={busy} onClick={() => void decide(item, 'ACCEPT')}>同意参加</button>
            <button type="button" disabled={busy} onClick={() => setConfirmation({ id: item.executionId, decision: 'DECLINE' })}>不参加</button>
          </>}
          {item.status === 'ACCEPTED' && item.canWithdraw && <button type="button" disabled={busy}
            onClick={() => setConfirmation({ id: item.executionId, decision: 'WITHDRAW' })}>撤回同意</button>}
        </div>}
      </div>
    </article>)}
    {!error && cursor && <button type="button" disabled={busy} onClick={() => void more()}>查看更多参与确认</button>}
  </section>
}
