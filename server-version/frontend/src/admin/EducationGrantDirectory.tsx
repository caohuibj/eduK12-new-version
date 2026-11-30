import { useId, useRef, useState } from 'react'
import api from '../api/client'

export type GrantTarget = { id: string; name: string }

export default function EducationGrantDirectory({ label, product, selected, onSelect }: {
  label: string
  product?: 'SCHOOL' | 'TEACHER'
  selected: GrantTarget | null
  onSelect: (target: GrantTarget) => void
}) {
  const inputId = useId()
  const [keyword, setKeyword] = useState('')
  const [results, setResults] = useState<GrantTarget[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef(0)

  async function search() {
    if (!keyword.trim()) return
    const sequence = ++request.current
    setBusy(true)
    setError('')
    setResults(null)
    try {
      const query = new URLSearchParams({ keyword: keyword.trim() })
      let matches: GrantTarget[]
      if (product) {
        query.set('entry', product === 'SCHOOL' ? 'HUISCHOOL' : 'HUITEACHER')
        const { data } = await api.get<{ accounts: Array<{ id: string; username: string }> }>('/admin/permissions/accounts?' + query)
        matches = (data?.accounts ?? []).map(account => ({ id: account.id, name: account.username }))
      } else {
        const { data } = await api.get<GrantTarget[]>('/admin/permissions/education/schools?' + query)
        matches = data ?? []
      }
      if (sequence === request.current) setResults(matches)
    } catch (cause) {
      if (sequence === request.current) setError(cause instanceof Error ? cause.message : '暂时无法搜索，请重试。')
    } finally {
      if (sequence === request.current) setBusy(false)
    }
  }

  return <div className="sys-grant-directory">
    {selected && <p className="sys-selection">已选 <strong>{selected.name}</strong></p>}
    <form className="sys-grant-search" onSubmit={event => { event.preventDefault(); void search() }}>
      <label htmlFor={inputId}>{label}</label>
      <div>
        <input id={inputId} value={keyword} maxLength={100} onChange={event => {
          request.current++
          setKeyword(event.target.value)
          setResults(null)
          setError('')
          setBusy(false)
        }} />
        <button type="submit" disabled={busy || !keyword.trim()}>{busy ? '搜索中…' : '搜索'}</button>
      </div>
    </form>
    {error && <p role="alert">{error}</p>}
    {results && results.length === 0 && <p role="status">没有匹配结果，请调整名称。</p>}
    {results && results.length > 0 && <ul className="sys-picker-results" aria-label={label + '结果'}>
      {results.map(target => <li key={target.id}>
        <button type="button" onClick={() => { onSelect(target); setResults(null) }}>{target.name}</button>
      </li>)}
    </ul>}
  </div>
}
