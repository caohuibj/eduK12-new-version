import { useEffect, useState } from 'react'
import { cognitiveApi, type FluencyReviewPage, type WordDecision } from './api'

export default function FluencyWordReview({
  assignmentId,
  record,
  finishedAt,
}: {
  assignmentId: string
  record: string
  finishedAt: string
}) {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState<FluencyReviewPage | null>(null)
  const [decisions, setDecisions] = useState<WordDecision[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [reload, setReload] = useState(0)
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    if (!open) return
    let active = true
    setPage(null)
    setError('')
    cognitiveApi
      .fluencyReview(assignmentId, record, finishedAt)
      .then((r) => {
        if (!active) return
        if (r.code !== 0 || !r.data) throw Error(r.message || '复核记录不可用')
        setPage(r.data)
        setDecisions(r.data.decisions)
      })
      .catch((err) => {
        if (active) setError(err.message || '读取失败')
      })
    return () => {
      active = false
    }
  }, [open, assignmentId, record, finishedAt, reload])
  async function save() {
    if (!page || busy) return
    setBusy(true)
    setError('')
    try {
      const r = await cognitiveApi.saveFluencyReview(assignmentId, {
        record,
        finishedAt,
        revision: page.revision,
        decisions,
      })
      if (r.code !== 0 || !r.data) throw Error(r.message || '保存失败')
      setPage(r.data)
      setDecisions(r.data.decisions)
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }
  if (!open)
    return (
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        查看或复核类别词
      </button>
    )
  return (
    <section className="staff-panel staff-panel--padded" aria-label="主试逐词复核">
      <h3>主试逐词复核</h3>
      {error && (
        <p role="alert">
          {error}{' '}
          <button type="button" disabled={busy} onClick={() => setReload((n) => n + 1)}>
            重新读取
          </button>
        </p>
      )}
      {!page && !error && <p role="status">正在读取本份待核词…</p>}
      {page && (
        <>
          <p>
            复核记录第 {page.revision} 版。已确认 {page.confirmed} 词，其中词库确认 {page.matched} 词。 类别外{' '}
            {page.excluded} 词，待核 {page.pending} 词。原始作答和首次报告单独保留。
          </p>
          {page.words.map((t) => {
            const same = (d: WordDecision) => d.category === t.category && d.word === t.word
            return (
              <label className="block mb-2" key={t.category + ':' + t.word}>
                {t.category === 'animals' ? '动物' : '水果'} · {t.word}（{t.count} 轮）
                <select
                  disabled={busy}
                  value={decisions.find(same)?.verdict ?? ''}
                  onChange={(event) => {
                    const value = event.target.value
                    setSaved(false)
                    setDecisions((prev) => {
                      const next = prev.filter((d) => !same(d))
                      if (value === 'included' || value === 'excluded')
                        next.push({ category: t.category, word: t.word, verdict: value })
                      return next
                    })
                  }}
                >
                  <option value="">待核</option>
                  <option value="included">属于本类别</option>
                  <option value="excluded">类别外</option>
                </select>
              </label>
            )
          })}
          {page.words.length > 0 && (
            <button type="button" disabled={busy} onClick={() => void save()}>
              保存复核
            </button>
          )}
          {saved && <span role="status">复核已保存</span>}
        </>
      )}
    </section>
  )
}
