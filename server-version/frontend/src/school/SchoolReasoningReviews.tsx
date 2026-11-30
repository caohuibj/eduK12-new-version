import { useId, useRef, useState, type FormEvent } from 'react'
import type { SchoolApi } from './SchoolRecovery'

const base = '/cognitive-ability/reasoning-reviews'
const taskLabels = { T01: '概念概括', T02: '表达性词汇', T03: '一般事实知识', T04: '实际情境解释' } as const
type Task = keyof typeof taskLabels
type Summary = { id: string; taskId: Task; submitted: boolean; kind: 'RATING' | 'ADJUDICATION' }
type Review = Summary & { artifactDigest: string; rubricVersion: string; prompt: string; response: string; anchors: string[] }
type Queue = { mayAssign: boolean; hasMore: boolean; reviews: Summary[] }
type Candidate = {
  itemId: string; taskId: Task; prompt: string; response: string; sourceArtifactHash: string; assigned: boolean; ratersRequired: 1 | 3
}
type CandidateRow = Pick<Candidate, 'itemId' | 'taskId' | 'assigned'>
type Rater = { userId: string; username: string }
type Redaction = { start: number; end: number }
type Result = {
  taskId: Task; pendingItems: number; validItems: number; missingItems: number;
  numerator: number | null; denominator: number | null; status: 'VALID' | 'MISSING' | 'PENDING_REVIEW'
}
const reviewerLabels = ['第一评分员', '第二评分员', '独立裁决员'] as const
const path = (id: string) => base + '/' + encodeURIComponent(id)
const failure = (cause: unknown) => cause instanceof Error ? cause.message : '言语测验复核暂不可用。'
function invalidReviewAccess(cause: unknown) {
  if (typeof cause !== 'object' || cause === null) return false
  const { status, code } = cause as { status?: number; code?: string }
  return status === 401 || status === 403 || code === 'REASONING_REVIEW_INACTIVE'
}
const query = (record: Record<string, string>) => '?' + new URLSearchParams(record).toString()

function renderedRedaction(value: string, redactions: Redaction[]) {
  let cursor = 0
  let result = ''
  for (const { start, end } of redactions) {
    result += value.slice(cursor, start) + '〔已去标识〕'
    cursor = end
  }
  return result + value.slice(cursor)
}

function ReasoningAssignments({ api, organizationId }: { api: SchoolApi; organizationId: string }) {
  const raterSelect = useId()
  const originalText = useRef<HTMLTextAreaElement>(null)
  const [attemptId, setAttemptId] = useState('')
  const [slotKey, setSlotKey] = useState('')
  const [lookup, setLookup] = useState<{ attemptId: string; slotKey: string } | null>(null)
  const [candidates, setCandidates] = useState<CandidateRow[] | null>(null)
  const [item, setItem] = useState<Candidate | null>(null)
  const [chosen, setChosen] = useState<string[]>([])
  const [redactions, setRedactions] = useState<Redaction[]>([])
  const [raters, setRaters] = useState<Rater[]>([])
  const [search, setSearch] = useState('')
  const [searched, setSearched] = useState('')
  const [raterPage, setRaterPage] = useState(0)
  const [moreRaters, setMoreRaters] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function perform(run: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try { await run() } catch (cause) { setError(failure(cause)) }
    finally { setBusy(false) }
  }
  function setCandidate(candidate: Candidate | null) {
    setItem(candidate)
    setChosen(Array.from({ length: candidate?.ratersRequired ?? 0 }, () => ''))
    setRedactions([])
    setNotice('')
    setError('')
  }
  async function fetchCandidates(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = { attemptId: attemptId.trim(), slotKey: slotKey.trim() }
    if (!next.attemptId || !next.slotKey) return
    setCandidate(null)
    setResult(null)
    setCandidates(null)
    setLookup(null)
    await perform(async () => {
      const items = await api<CandidateRow[]>(base + '/candidates/' + encodeURIComponent(next.attemptId)
        + query({ organizationId, slotKey: next.slotKey }))
      setLookup(next)
      setCandidates(items)
    })
  }
  function fetchCandidate(candidate: CandidateRow) {
    if (!lookup || candidate.assigned) return
    setCandidate(null)
    void perform(async () => setCandidate(await api<Candidate>(
      base + '/candidates/' + encodeURIComponent(lookup.attemptId) + '/' + encodeURIComponent(candidate.itemId)
        + query({ organizationId, slotKey: lookup.slotKey }),
    )))
  }
  function markSelection() {
    if (!originalText.current) return
    const { selectionStart: start, selectionEnd: end } = originalText.current
    if (end <= start || redactions.some(range => start < range.end && range.start < end)) {
      setError('请选择一段未标记的个人信息。')
      return
    }
    setError('')
    setRedactions(current => [...current, { start, end }].sort((left, right) => left.start - right.start))
  }
  async function searchRaters(nextPage: number, nextSearch: string) {
    await perform(async () => {
      const matched = await api<{ raters: Rater[]; hasMore: boolean }>(base + '/raters'
        + query({ organizationId, page: String(nextPage), q: nextSearch }))
      setRaters(current => [...new Map([...current, ...matched.raters].map(actor => [actor.userId, actor])).values()])
      setRaterPage(nextPage)
      setSearched(nextSearch)
      setMoreRaters(matched.hasMore)
      if (!matched.raters.length) setNotice('当前查询没有匹配的评分员。')
    })
  }
  async function assign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!lookup || !item || chosen.some(id => !id) || new Set(chosen).size !== chosen.length) {
      setError('请选择不同的评分员。')
      return
    }
    const deidentified = new FormData(event.currentTarget).get('verifiedRedaction') === 'on'
    if (!deidentified) return
    await perform(async () => {
      try {
        await api(base, 'POST', { ...lookup, organizationId, itemId: item.itemId,
          sourceArtifactHash: item.sourceArtifactHash, raters: chosen, deidentified, redactions })
      } catch (cause) {
        if (invalidReviewAccess(cause)) setCandidate(null)
        throw cause
      }
      setCandidates(rows => rows?.map(row => row.itemId === item.itemId ? { ...row, assigned: true } : row) ?? null)
      setCandidate(null)
      setNotice('已分配并锁定盲评材料。')
    })
  }
  return <details className="space-y-3">
    <summary>分配言语答卷复核</summary>
    {error && <p role="alert" className="hs-alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <form onSubmit={event => void fetchCandidates(event)} className="space-y-2">
      <label className="block">已完成答卷编号<input required maxLength={160} value={attemptId} onChange={event => setAttemptId(event.target.value)} /></label>
      <label className="block">测验环节编号<input required maxLength={240} value={slotKey} onChange={event => setSlotKey(event.target.value)} /></label>
      <button type="submit" disabled={busy}>查找待复核作答</button>
    </form>
    {candidates?.length === 0 && <p>此环节没有需要人工评分的作答。</p>}
    {!!candidates?.length && <ul>{candidates.map((candidate, index) => <li key={candidate.itemId}>
      <button type="button" disabled={busy || candidate.assigned} onClick={() => fetchCandidate(candidate)}>
        {taskLabels[candidate.taskId]}第 {index + 1} 题{candidate.assigned ? ' · 已分配' : ''}
      </button>
    </li>)}</ul>}
    {item && <form key={item.itemId} onSubmit={event => void assign(event)} className="space-y-3">
      <h3 className="font-semibold">{item.prompt}</h3>
      <label className="block">选择需移除的个人信息
        <textarea ref={originalText} className="block w-full" rows={4} readOnly value={item.response} />
      </label>
      <button type="button" disabled={busy || redactions.length >= 24} onClick={markSelection}>遮盖选中文字</button>
      {redactions.length > 0 && <button type="button" disabled={busy} onClick={() => setRedactions([])}>重新遮盖</button>}
      <div><p>评分员将看到的内容</p><p className="whitespace-pre-wrap break-words">{renderedRedaction(item.response, redactions)}</p></div>
      <label className="block"><input required type="checkbox" name="verifiedRedaction" />我已核对作答中的个人信息并完成去标识。</label>
      <div className="space-y-2">
        <label className="block">搜索本校合格评分员<input maxLength={120} value={search} onChange={event => setSearch(event.target.value)} /></label>
        <button type="button" disabled={busy} onClick={() => void searchRaters(1, search.trim())}>查找评分员</button>
        {moreRaters && <button type="button" disabled={busy} onClick={() => void searchRaters(raterPage + 1, searched)}>加载更多评分员</button>}
        {chosen.map((value, index) => <label className="block" key={index} htmlFor={raterSelect + '-' + index}>
          {reviewerLabels[index]}
          <select id={raterSelect + '-' + index} required value={value}
            onChange={event => setChosen(current => current.map((id, position) => position === index ? event.target.value : id))}>
            <option value="">请选择</option>
            {raters.map(rater => <option key={rater.userId} value={rater.userId} disabled={chosen.includes(rater.userId) && value !== rater.userId}>
              {rater.username}
            </option>)}
          </select>
        </label>)}
      </div>
      <button type="submit" disabled={busy}>确认分派</button>
    </form>}
    {lookup && <button type="button" disabled={busy} onClick={() => void perform(async () => {
      setResult(await api<Result>(base + '/outcome/' + encodeURIComponent(lookup.attemptId) + query({ organizationId, slotKey: lookup.slotKey })))
    })}>查看复核结果</button>}
    {result && <div role="status">
      <p>{taskLabels[result.taskId]} · {result.status === 'PENDING_REVIEW' ? '待评分' : result.status === 'MISSING' ? '无有效作答' : '已完成评分'}</p>
      {result.numerator !== null && <p>本次得分 {result.numerator} / {result.denominator}</p>}
      <p>有效 {result.validItems} 题，待评分 {result.pendingItems} 题，缺失 {result.missingItems} 题。</p>
    </div>}
  </details>
}

function ReasoningWorkbench({ api, organizationId }: { api: SchoolApi; organizationId: string }) {
  const [queue, setQueue] = useState<Queue | null>(null)
  const [page, setPage] = useState(1)
  const [view, setView] = useState<Review | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function perform(run: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try { await run() } catch (cause) { setError(failure(cause)) }
    finally { setBusy(false) }
  }
  function fetchQueue(targetPage: number) {
    return perform(async () => {
      setQueue(await api<Queue>(base + query({ organizationId, page: String(targetPage) })))
      setPage(targetPage)
    })
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!view || view.submitted) return
    const points = new FormData(event.currentTarget).get('points')
    if (points !== '0' && points !== '1' && points !== '2') return
    await perform(async () => {
      try {
        await api(path(view.id), 'PUT', { points: Number(points), artifactDigest: view.artifactDigest, rubricVersion: view.rubricVersion })
      } catch (cause) {
        if (invalidReviewAccess(cause)) {
          setView(null)
          setQueue(null)
          setPage(1)
        }
        throw cause
      }
      setView({ ...view, submitted: true })
      setQueue(current => current ? { ...current, reviews: current.reviews.map(row => row.id === view.id ? { ...row, submitted: true } : row) } : null)
      setMessage('评分已锁定。')
    })
  }

  return <details className="hs-panel space-y-3">
    <summary>言语测验盲评</summary>
    {error && <p role="alert" className="hs-alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {!view && <>
      <button type="button" disabled={busy} onClick={() => void fetchQueue(queue ? page : 1)}>{queue ? '刷新评分任务' : '查看评分任务'}</button>
      {queue?.reviews.length === 0 && <p>本页没有分配给您的评分任务。</p>}
      {!!queue?.reviews.length && <ul>{queue.reviews.map((row, index) => <li key={row.id}>
        <button type="button" disabled={busy} onClick={() => void perform(async () => setView(await api<Review>(path(row.id))))}>
          {taskLabels[row.taskId]} {index + 1} · {row.kind === 'ADJUDICATION' ? '独立裁决' : '独立评分'}{row.submitted ? ' · 已提交' : ''}
        </button>
      </li>)}</ul>}
      {page > 1 && <button type="button" disabled={busy} onClick={() => void fetchQueue(page - 1)}>上一页</button>}
      {queue?.hasMore && <button type="button" disabled={busy} onClick={() => void fetchQueue(page + 1)}>下一页</button>}
      {queue?.mayAssign && <ReasoningAssignments api={api} organizationId={organizationId} />}
    </>}
    {view && <div className="space-y-3">
      <button type="button" disabled={busy} onClick={() => { setView(null); setError(''); setMessage('') }}>返回评分任务</button>
      <h3 className="font-semibold">{view.prompt}</h3>
      <p className="whitespace-pre-wrap break-words">{view.response}</p>
      {view.kind === 'ADJUDICATION' && <p>请根据本题的评分规则独立裁决。</p>}
      {view.submitted ? <p>您已提交此版本的评分。</p> : <form key={view.id} className="space-y-3" onSubmit={event => void submit(event)}>
        <fieldset disabled={busy}>
          <legend>选择和作答相符的评分</legend>
          {view.anchors.map((anchor, points) => <label className="block min-h-11" key={points}>
            <input required type="radio" name="points" value={points} />{points} 分 · {anchor}
          </label>)}
        </fieldset>
        <button type="submit" disabled={busy}>确认并锁定评分</button>
      </form>}
    </div>}
  </details>
}

export default function SchoolReasoningReviews(props: { api: SchoolApi; organizationId: string }) {
  return <ReasoningWorkbench key={props.organizationId} {...props} />
}
