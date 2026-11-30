import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { SchoolApi } from './SchoolRecovery'

export type MathSupportActionCard = {
  key: string; version: string; title: string; purpose: string; materials: string[];
  steps: string[]; adultScript: string; ageAdaptation: string; frequency: string;
  estimatedDuration: string; suggestedReviewDays: number; evidenceToRecord: string;
  followupQuestions: string[]; stopOrAdjust: string
}
type OwnerRole = 'STUDENT' | 'PARENT' | 'TEACHER'
type Status = 'PROPOSED' | 'ACCEPTED' | 'IN_PROGRESS' | 'REVIEWED' | 'DECLINED' | 'CANCELLED'
type ActionState = { actions: Action[]; episodeRevision: number; canWrite?: boolean }
type Review = { id: string; doneCount: number; whatHelped: string; whatWasHard: string; nextChoice: 'continue' | 'change' | 'stop'; recordedAt: string }
type Action = {
  id: string; status: Status; revision: number; dueAt: string; card: MathSupportActionCard
  canDecide: boolean; canReview: boolean; canRevise: boolean; followups: Review[]
}

const statusName: Record<Status, string> = {
  PROPOSED: '待确认', ACCEPTED: '已选择', IN_PROGRESS: '进行中', REVIEWED: '已回看', DECLINED: '已婉拒', CANCELLED: '已结束',
}
const reviewChoice = { continue: '继续尝试', change: '调整做法', stop: '到此结束' } as const
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' })

function localMinute(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

function ActionCard({ card }: { card: MathSupportActionCard }) {
  return <div className="hs-math-action-description">
    <p>{card.purpose}</p>
    <p>{card.estimatedDuration} · {card.frequency}</p>
    <details>
      <summary>材料与步骤</summary>
      <p>{card.materials.join('、')}</p>
      <ol>{card.steps.map(step => <li key={step}>{step}</li>)}</ol>
      <p>{card.ageAdaptation}</p>
      <p>{card.adultScript}</p>
      <p>{card.evidenceToRecord}</p>
      <p>{card.stopOrAdjust}</p>
    </details>
  </div>
}

export function SchoolMathSupportActions({ api, episodeId, suggestions, evidenceRefs, ownerRole }: {
  api: SchoolApi; episodeId: string; suggestions: MathSupportActionCard[]; evidenceRefs: string[]; ownerRole: OwnerRole
}) {
  const endpoint = '/math-support/episodes/' + encodeURIComponent(episodeId) + '/actions'
  const [state, setState] = useState<ActionState>()
  const actions = state?.actions
  const canWrite = state?.canWrite !== false
  const [selection, setSelection] = useState<MathSupportActionCard>()
  const [adjusting, setAdjusting] = useState<Action>()
  const [reviewing, setReviewing] = useState<Action>()
  const [date, setDate] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const keys = useRef(new Map<string, string>())
  useEffect(() => {
    let current = true
    void api<ActionState>(endpoint).then(data => { if (current) setState(data) }).catch(cause => {
      if (current) setError(cause instanceof Error ? cause.message : '行动暂时无法读取')
    })
    return () => { current = false }
  }, [api, endpoint])

  async function write(path: string, method: 'POST' | 'PATCH', payload: object, revision?: number) {
    if (busy || !canWrite) return false
    setBusy(true)
    setError('')
    const key = JSON.stringify([path, method, payload, revision])
    const command = keys.current.get(key) ?? crypto.randomUUID()
    keys.current.set(key, command)
    try {
      await api(path, method, payload, {
        headers: { 'Idempotency-Key': command, ...(revision === undefined ? {} : { 'If-Match': String(revision) }) },
      })
      setState(await api<ActionState>(endpoint))
      keys.current.delete(key)
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '行动暂未保存')
      return false
    } finally {
      setBusy(false)
    }
  }

  function propose(card: MathSupportActionCard) {
    setAdjusting(undefined)
    setSelection(card)
    const reviewLead = Math.max(1, card.suggestedReviewDays * 24 - 2) * 3_600_000
    setDate(localMinute(new Date(Date.now() + reviewLead)))
  }

  async function setStatus(action: Action, status: Status) {
    await write('/math-support/actions/' + encodeURIComponent(action.id), 'PATCH', { status, revision: action.revision }, action.revision)
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const dueAt = new Date(date)
    if (!Number.isFinite(dueAt.getTime())) return
    if (selection && state && await write(endpoint, 'POST',
      { actionKey: selection.key, evidenceRefs, ownerRole, dueAt: dueAt.toISOString() }, state.episodeRevision)) {
      setSelection(undefined)
    } else if (adjusting && await write('/math-support/actions/' + encodeURIComponent(adjusting.id), 'PATCH',
      { revision: adjusting.revision, dueAt: dueAt.toISOString() }, adjusting.revision)) {
      setAdjusting(undefined)
    }
  }

  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!reviewing) return
    const values = new FormData(event.currentTarget)
    const result = await write('/math-support/actions/' + encodeURIComponent(reviewing.id) + '/followups', 'POST', {
      doneCount: Number(values.get('doneCount')), whatHelped: values.get('whatHelped'), whatWasHard: values.get('whatWasHard'),
      nextChoice: values.get('nextChoice'),
    }, reviewing.revision)
    if (result) setReviewing(undefined)
  }

  return <section className="hs-math-actions" aria-label="支持行动">
    <h3>支持行动</h3>
    {error && <div>
      <p role="alert">{error}</p>
      <button type="button" disabled={busy} onClick={() => void api<ActionState>(endpoint)
        .then(data => { setState(data); setError('') })
        .catch(cause => setError(cause instanceof Error ? cause.message : '行动暂时无法读取'))}>刷新行动状态</button>
    </div>}
    {busy && <p role="status">正在保存…</p>}
    {!actions && !error && <p role="status">正在读取行动…</p>}
    {!canWrite && <p>档案已结束，可回看已保存的行动记录。</p>}
    {canWrite && suggestions.filter(card => !actions?.some(action => action.card.key === card.key && ['PROPOSED', 'ACCEPTED', 'IN_PROGRESS'].includes(action.status)))
      .map(card => <article key={card.key}>
        <h4>{card.title}</h4>
        <ActionCard card={card} />
        <button type="button" disabled={busy || !state} onClick={() => propose(card)}>设定回看时间</button>
      </article>)}
    {canWrite && (selection || adjusting) && <form onSubmit={event => void save(event)}>
      <h4>{selection?.title ?? adjusting?.card.title}</h4>
      <label>回看时间<input type="datetime-local" value={date} onChange={event => setDate(event.target.value)} required /></label>
      <div className="hs-math-action-buttons">
        <button type="submit" disabled={busy}>{selection ? '添加行动' : '保存调整'}</button>
        <button type="button" disabled={busy} onClick={() => { setSelection(undefined); setAdjusting(undefined) }}>返回</button>
      </div>
    </form>}
    {actions?.map(action => <article key={action.id}>
      <h4>{action.card.title}</h4>
      <p>{statusName[action.status]} · {dateFormat.format(new Date(action.dueAt))}回看</p>
      <ActionCard card={action.card} />
      <div className="hs-math-action-buttons">
        {action.canDecide && action.status === 'PROPOSED' && <>
          <button type="button" disabled={busy} onClick={() => void setStatus(action, 'ACCEPTED')}>愿意尝试</button>
          <button type="button" disabled={busy} onClick={() => void setStatus(action, 'DECLINED')}>暂不尝试</button>
        </>}
        {action.canDecide && action.status === 'ACCEPTED' &&
          <button type="button" disabled={busy} onClick={() => void setStatus(action, 'IN_PROGRESS')}>开始尝试</button>}
        {action.canReview && ['ACCEPTED', 'IN_PROGRESS'].includes(action.status) &&
          <button type="button" disabled={busy} onClick={() => setReviewing(action)}>记录回看</button>}
        {action.canRevise && !['DECLINED', 'CANCELLED'].includes(action.status) &&
          <button type="button" disabled={busy} onClick={() => {
            setSelection(undefined); setAdjusting(action); setDate(localMinute(new Date(action.dueAt)))
          }}>调整回看时间</button>}
        {action.canRevise && ['ACCEPTED', 'IN_PROGRESS'].includes(action.status) &&
          <button type="button" disabled={busy} onClick={() => void setStatus(action, 'CANCELLED')}>结束行动</button>}
      </div>
      {action.followups.map(item => <div className="hs-math-followup-result" key={item.id}>
        <p>{dateFormat.format(new Date(item.recordedAt))} · 尝试 {item.doneCount} 次 · {reviewChoice[item.nextChoice]}</p>
        {item.whatHelped && <p>{item.whatHelped}</p>}
        {item.whatWasHard && <p>{item.whatWasHard}</p>}
      </div>)}
      {canWrite && reviewing?.id === action.id && <form onSubmit={event => void review(event)}>
        <h5>回看这项行动</h5>
        {action.card.followupQuestions.map(question => <p key={question}>{question}</p>)}
        <label>实际尝试次数<input type="number" name="doneCount" min={0} max={100} defaultValue={0} required /></label>
        <label>哪些做法有帮助<textarea name="whatHelped" maxLength={300} rows={2} /></label>
        <label>遇到了哪些困难<textarea name="whatWasHard" maxLength={300} rows={2} /></label>
        <label>接下来怎么做<select name="nextChoice" required defaultValue="">
          <option value="" disabled>请选择</option>
          {Object.entries(reviewChoice).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <div className="hs-math-action-buttons">
          <button type="submit" disabled={busy}>保存回看</button>
          <button type="button" disabled={busy} onClick={() => setReviewing(undefined)}>返回</button>
        </div>
      </form>}
    </article>)}
  </section>
}
