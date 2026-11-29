import React, { useState } from 'react'
import { workBank, type WorkKey } from './work-bank'
export type Idea =
  | { decision: 'valid'; category: string; novelty: number }
  | { decision: 'duplicate' | 'off_topic' | 'infeasible' }
export interface Rating {
  code: string
  scores?: [number, number, number]
  ideas?: Idea[]
}
const codes = ['收纳', '固定连接', '移动传送', '标记提示', '保护遮挡', '建造造型', '游戏学习', '声音节奏']
export function RatingSheet({
  kind,
  sample,
  slot,
  priorCode,
  onDone,
}: {
  kind: WorkKey
  sample: string
  slot: number
  priorCode?: string
  onDone: (r: Rating) => void
}) {
  const [code, setCode] = useState(''),
    [scores, setScores] = useState([-1, -1, -1])
  const lines = sample
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
  const [ideas, setIdeas] = useState<Array<{ decision: string; category: string; novelty: number }>>(() =>
    lines.map(() => ({ decision: '', category: '', novelty: -1 })),
  )
  const [error, setError] = useState('')
  const update = (index: number, patch: Partial<(typeof ideas)[number]>) =>
    setIdeas((a) => a.map((x, i) => (i === index ? { ...x, ...patch } : x)))
  function save() {
    const token = code.trim().toUpperCase()
    if (!/^[A-Z0-9-]{2,16}$/.test(token) || token === priorCode) {
      setError('请填写本次评分人的独立代码，两个代码应不同。')
      return
    }
    if (kind !== 'alternativeuses') {
      if (scores.some((x) => x < 0)) {
        setError('请逐项录入三项评分。')
        return
      }
      onDone({ code: token, scores: [scores[0], scores[1], scores[2]] })
      return
    }
    if (ideas.some((i) => !i.decision || (i.decision === 'valid' && (!i.category.trim() || i.novelty < 0)))) {
      setError('请为每条想法录入判定、类别及题目特定新意。')
      return
    }
    onDone({
      code: token,
      ideas: ideas.map((i) =>
        i.decision === 'valid'
          ? { decision: 'valid', category: i.category.trim(), novelty: i.novelty }
          : { decision: i.decision as 'duplicate' | 'off_topic' | 'infeasible' },
      ),
    })
  }
  return (
    <section>
      <h2>录入独立评分单 {slot}</h2>
      <p>两名评分人分别看同一份去标识作品，再交给主试录入。按原单填写；上一份评分对第二份隐藏。</p>
      <blockquote style={{ whiteSpace: 'pre-wrap' }}>{sample}</blockquote>
      <label>
        评分人代码
        <input
          maxLength={16}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="机构内匿名代码"
        />
      </label>
      {kind === 'alternativeuses' ? (
        <>
          <p>
            先排除重复、离题或无法实施的想法。可行且功能相同的想法使用同一类别名。新意按本题示例记录，0
            为常用办法，1 为有具体调整，2 为少见且说明了可行做法。
          </p>
          <datalist id="idea-categories">
            {codes.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          {lines.map((line, i) => (
            <fieldset key={i}>
              <legend>
                想法 {i + 1} · {line}
              </legend>
              <label>
                想法判定
                <select value={ideas[i].decision} onChange={(e) => update(i, { decision: e.target.value })}>
                  <option value="">请选择</option>
                  {[
                    ['valid', '可行且独立'],
                    ['duplicate', '重复'],
                    ['off_topic', '离题'],
                    ['infeasible', '不可实施'],
                  ].map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              {ideas[i].decision === 'valid' && (
                <>
                  <label>
                    用途类别
                    <input
                      list="idea-categories"
                      value={ideas[i].category}
                      maxLength={20}
                      onChange={(e) => update(i, { category: e.target.value })}
                    />
                  </label>
                  <label>
                    题目特定新意
                    <select
                      value={ideas[i].novelty}
                      onChange={(e) => update(i, { novelty: Number(e.target.value) })}
                    >
                      <option value={-1}>请选择</option>
                      {[0, 1, 2].map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
            </fieldset>
          ))}
        </>
      ) : (
        workBank[kind].dims.map((d, i) => (
          <label key={d[0]}>
            {d[1]}
            <select
              value={scores[i]}
              onChange={(e) => setScores((a) => a.map((v, j) => (i === j ? Number(e.target.value) : v)))}
            >
              <option value={-1}>请选择</option>
              {d[2].map((anchor, n) => (
                <option key={n} value={n}>
                  {n} · {anchor}
                </option>
              ))}
            </select>
          </label>
        ))
      )}
      {error && <p role="alert">{error}</p>}
      <button type="button" className="btn-primary" onClick={save}>
        {slot === 1 ? '锁定第一份评分' : '确认第二份评分'}
      </button>
    </section>
  )
}
