import { useEffect, useState } from 'react'
import type { SchoolApi } from './SchoolRecovery'

type RecordView = { form: string; completedAt: string; cards: string[] }
type Comparison = { status: 'PENDING' } | { status: 'READY'; message: string; current: RecordView; previous: RecordView | null }
const chineseDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' })

export function SchoolMathSupportRetest({ api, episodeId }: { api: SchoolApi; episodeId: string }) {
  const [comparison, setComparison] = useState<Comparison>()
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    void api<Comparison>('/math-support/episodes/' + encodeURIComponent(episodeId) + '/retest').then(result => {
      if (current) setComparison(result)
    }).catch(cause => {
      if (current) setError(cause instanceof Error ? cause.message : '两次施测记录暂不可用。')
    })
    return () => { current = false }
  }, [api, episodeId])

  return <section className="hs-math-retest" aria-label="两次施测记录">
    {error && <p role="alert">{error}</p>}
    {!error && comparison?.status !== 'READY' && <p role="status">
      {comparison?.status === 'PENDING' ? '本次记录交卷后可查看。' : '正在读取施测记录…'}
    </p>}
    {comparison?.status === 'READY' && <>
      <p>{comparison.message}</p>
      <div className="hs-math-retest-grid">
        {[{ label: '前次', visit: comparison.previous }, { label: '本次', visit: comparison.current }].map(({ label, visit }) =>
          <article key={label}>
            <h3>{label}{visit ? ' · ' + visit.form + ' 卷' : ''}</h3>
            {visit ? <>
              <p>{chineseDate.format(new Date(visit.completedAt))}</p>
              {visit.cards.length ? <ul>{visit.cards.map((card, index) => <li key={index}>{card}</li>)}</ul>
                : <p>这次没有可以回看的题目或自评结果。</p>}
            </> : <p>前次记录暂不可用。</p>}
          </article>)}
      </div>
    </>}
  </section>
}
