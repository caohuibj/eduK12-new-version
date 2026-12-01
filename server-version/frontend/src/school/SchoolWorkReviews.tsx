import { useState, type FormEvent } from 'react'
import type { SchoolApi } from './SchoolRecovery'

const base = '/student-development/work-reviews'
const categories = ['组织标记', '容器承载', '工具功能', '艺术表达', '游戏学习', '环境保护', '其他']
const criteria = { FORMAL: ['point1', 'point2', 'point3', 'point4'], REVISE: ['issue', 'fit', 'improvement', 'test'],
  DESIGN: ['diversity', 'constraints', 'reasoning', 'test'] } as const
type Stage = keyof typeof criteria | 'DIVERGE'
type ReviewSummary = { id: string; task: 'G05' | 'G07'; submitted: boolean }
type Review = ReviewSummary & { artifactDigest: string; rubricVersion: string; stage: Stage; stem: string;
  response: { text: string } | { ideas: string[] }; rubric: string[]; disputed?: string[] }

function pick(data: FormData, key: string) { return String(data.get(key) ?? '') }

function ratingFor(review: Review, data: FormData) {
  if (review.stage !== 'DIVERGE') return Object.fromEntries(criteria[review.stage].map(key => [key, Number(pick(data, key))]))
  if (!('ideas' in review.response)) throw new Error('作品与评分规则不一致。')
  return { ideas: review.response.ideas.map((_, i) => {
    const disposition = pick(data, i + '-disposition')
    const valid = disposition === 'valid'
    const duplicate = disposition.startsWith('duplicate:') ? Number(disposition.slice(10)) : null
    const category = valid ? pick(data, i + '-category') : null
    const novelty = pick(data, i + '-novelty')
    if (!disposition || (valid && (!category || !novelty))) throw new Error('请填写每条有效想法的类别和新意。')
    return { valid, duplicateOf: duplicate, category, novelty: valid ? Number(novelty) : null,
      categoryNote: category === '其他' ? pick(data, i + '-other').trim() : null }
  }) }
}

function IdeaRows({ ideas }: { ideas: string[] }) {
  return <div className="space-y-4">
    {ideas.map((idea, i) => <fieldset className="space-y-2 rounded border border-slate-300 p-3" key={i}>
      <legend>想法 {i + 1}</legend>
      <p className="whitespace-pre-wrap break-words">{idea}</p>
      <label className="block">有效性
        <select required name={i + '-disposition'} defaultValue="">
          <option value="">请选择</option><option value="valid">有效</option><option value="invalid">不符合本题条件</option>
          {ideas.slice(0, i).map((_, j) => <option key={j} value={'duplicate:' + j}>与较早的想法 {j + 1} 重复</option>)}
        </select>
      </label>
      <label className="block">类别（有效时）
        <select name={i + '-category'} defaultValue="">
          <option value="">请选择</option>{categories.map(category => <option key={category}>{category}</option>)}
        </select>
      </label>
      <label className="block">其他类别的说明<input name={i + '-other'} maxLength={120} /></label>
      <label className="block">新意（有效时）
        <select name={i + '-novelty'} defaultValue="">
          <option value="">请选择</option><option value="0">0</option><option value="1">1</option><option value="2">2</option>
        </select>
      </label>
    </fieldset>)}
  </div>
}

export default function SchoolWorkReviews({ api, organizationId }: { api: SchoolApi; organizationId: string }) {
  const [stepUpCode, setStepUpCode] = useState('')
  const [list, setList] = useState<ReviewSummary[] | null>(null)
  const [view, setView] = useState<Review | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const path = (id: string) => base + '/' + encodeURIComponent(id)
  async function read(reviewId?: string) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (reviewId) setView(await api<Review>(path(reviewId)))
      else setList(await api<ReviewSummary[]>(base + '?organizationId=' + encodeURIComponent(organizationId)))
    } catch (cause) { setError(cause instanceof Error ? cause.message : '复核记录暂不可用。') }
    finally { setBusy(false) }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!view || view.submitted || busy) return
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const rating = ratingFor(view, data)
      if (stepUpCode) {
        await api('/auth/mfa/step-up', 'POST', { code: stepUpCode })
        setStepUpCode('')
      }
      await api(path(view.id), 'PUT', { rating, artifactDigest: view.artifactDigest, rubricVersion: view.rubricVersion })
      setView({ ...view, submitted: true })
      setList(list?.map(row => row.id === view.id ? { ...row, submitted: true } : row) ?? null)
      setMessage('评分已锁定。')
    } catch (cause) { setError(cause instanceof Error ? cause.message : '评分未保存。') }
    finally { setBusy(false) }
  }
  return <details className="hs-panel">
    <summary>学生发展作品盲评</summary>
    {error && <p role="alert" className="hs-alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {!view && <>
      <button type="button" disabled={busy} onClick={() => void read()}>{list ? '刷新复核列表' : '查看分配给我的复核'}</button>
      {list?.length === 0 && <p>当前没有作品复核。</p>}
      {!!list?.length && <ul>{list.map((item, i) => <li key={item.id}>
        <button type="button" disabled={busy} onClick={() => void read(item.id)}>
          {item.task === 'G05' ? '数学结构作品' : '创意作品'} {i + 1}{item.submitted ? ' · 已提交' : ''}
        </button>
      </li>)}</ul>}
    </>}
    {view && <div className="space-y-3">
      <button type="button" disabled={busy} onClick={() => { setView(null); setMessage(''); setError(''); setStepUpCode('') }}>返回复核列表</button>
      <h3 className="font-semibold">{view.stem}</h3>
      {view.disputed && <p>此次为分歧裁决。系统只将分歧项纳入裁决。</p>}
      {'text' in view.response && <p className="whitespace-pre-wrap break-words">{view.response.text}</p>}
      {view.submitted ? <p>您已提交此版本的评分。</p> : <form className="space-y-3" onSubmit={event => void submit(event)}>
        {view.stage === 'DIVERGE' && 'ideas' in view.response ? <>
          <ul>{view.rubric.map(rule => <li key={rule}>{rule}</li>)}</ul>
          <IdeaRows ideas={view.response.ideas} />
        </> : view.stage !== 'DIVERGE' && criteria[view.stage].map((key, index) => <label className="block" key={key}>
          {view.rubric[index]}{view.disputed?.includes(key) ? '（待裁决）' : ''}
          <select required defaultValue="" name={key}>
            <option value="">请选择</option><option value="0">0</option><option value="1">1</option>
            {view.stage !== 'FORMAL' && <option value="2">2</option>}
          </select>
        </label>)}
        <label className="block">动态验证码（验证过期时填写）
          <input value={stepUpCode} onChange={event => setStepUpCode(event.target.value)}
            inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} />
        </label>
        <button type="submit" disabled={busy}>确认并锁定评分</button>
      </form>}
    </div>}
  </details>
}
