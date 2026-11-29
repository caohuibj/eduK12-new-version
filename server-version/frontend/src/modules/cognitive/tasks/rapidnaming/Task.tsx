import React, { useEffect, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { ObservedTask } from '../shared/school-performance/ObservedTask'
import { ink } from '../shared/block-activities/object-drawings'
import { material, icons, grid, itemOrder } from './protocol'
import './naming.css'
type Mark = 'correct' | 'corrected' | 'error' | 'omitted' | 'uncertain'
interface Row {
  item: number
  icons: string[]
  elapsedMs: number
  status: 'observed' | 'interrupted'
  marks: Mark[]
}
const labels: Record<Mark, string> = {
  correct: '首次正确',
  corrected: '自我纠正',
  error: '错误',
  omitted: '遗漏',
  uncertain: '无法可靠判断',
}
function Icon({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 120 100" width="72" height="60" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="2.4">
        {ink[name].map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
    </svg>
  )
}
function Page({
  seed,
  item,
  practice,
  done,
}: {
  seed: string
  item: number
  practice: boolean
  done: (r: Row, ok: boolean) => void
}) {
  const names = grid(seed, item)
  const [phase, to] = useState<'familiar' | 'ready' | 'running' | 'mark'>(practice ? 'familiar' : 'ready'),
    [identified, setIdentified] = useState(0),
    [checking, setChecking] = useState(false),
    [marks, setMarks] = useState<Mark[]>(() => names.map(() => 'correct'))
  const [elapsed, time] = useState(0),
    [error, showError] = useState(false),
    [ready, setReady] = useState(false)
  const clock = useRef<number | null>(null),
    frame = useRef(0),
    closed = useRef(false)
  const stop = (status: Row['status']) => {
    if (closed.current) return
    if (status === 'observed' && clock.current === null) return
    const ms = clock.current === null ? 0 : Math.round(performance.now() - clock.current)
    if (status === 'interrupted') {
      closed.current = true
      done({ item, icons: names, status, elapsedMs: ms, marks: [] }, false)
    } else {
      time(Math.max(1, ms))
      to('mark')
    }
  }
  const lost = useRef(() => stop('interrupted'))
  lost.current = () => stop('interrupted')
  useEffect(() => {
    if (phase !== 'running') return
    frame.current = requestAnimationFrame(() => {
      clock.current = performance.now()
      setReady(true)
    })
    const blur = () => lost.current(),
      visible = () => {
        if (document.hidden) blur()
      }
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', visible)
    return () => {
      cancelAnimationFrame(frame.current)
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [phase])
  if (phase === 'familiar') {
    const [id, accepted] = icons[identified]
    return (
      <section>
        <h2>逐图核对熟悉度</h2>
        <p>请学生说出下面这幅图的名称。听到回答后，主试再核对可接受的说法。</p>
        <Icon name={id} />
        {checking ? (
          <>
            <p>主试核对用名「{accepted}」</p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setChecking(false)
                if (identified === icons.length - 1) to('ready')
                else setIdentified(identified + 1)
              }}
            >
              独立认出，继续
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setChecking(false)
                setIdentified(0)
              }}
            >
              示范后重新核对整组
            </button>
          </>
        ) : (
          <button type="button" className="btn-primary" onClick={() => setChecking(true)}>
            学生已作答，核对图名
          </button>
        )}
      </section>
    )
  }
  if (phase === 'ready')
    return (
      <section>
        <h2>{practice ? '练习图版' : '准备正式图版'}</h2>
        <p>
          请学生从左到右逐行连续命名。图版出现时开始计时，学生说完最后一幅后立即点结束，再核对各位置。请保持窗口可见。
        </p>
        <button type="button" className="btn-primary" onClick={() => to('running')}>
          显示图版并计时
        </button>
      </section>
    )
  return (
    <section>
      <h2>{phase === 'running' ? '逐行连续命名' : '主试逐格核对'}</h2>
      <div className="rapid-naming-sheet">
        {names.map((name, i) => (
          <div key={i}>
            <Icon name={name} />
            {phase === 'mark' && (
              <label>
                {i + 1}
                <select
                  aria-label={'第' + (i + 1) + '格判定'}
                  value={marks[i]}
                  onChange={(e) => setMarks((a) => a.map((m, j) => (i === j ? (e.target.value as Mark) : m)))}
                >
                  {Object.entries(labels).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        ))}
      </div>
      {phase === 'running' ? (
        <>
          <button type="button" className="btn-primary" disabled={!ready} onClick={() => stop('observed')}>
            最后一个图名已说完
          </button>
          <button type="button" className="btn-secondary" onClick={() => stop('interrupted')}>
            记录施测中断
          </button>
        </>
      ) : (
        <>
          <p>
            默认首次正确。逐格标出自纠、错误、遗漏和无法判断；如有无法判断，本页单列。用时{' '}
            {(elapsed / 1000).toFixed(1)} 秒。
          </p>
          <label>
            <input type="checkbox" checked={error} onChange={(e) => showError(e.target.checked)} />
            已对照完整图版逐格核实
          </label>
          <button
            type="button"
            className="btn-primary"
            disabled={!error}
            onClick={() =>
              done(
                { item, icons: names, status: 'observed', elapsedMs: elapsed, marks },
                !marks.includes('uncertain'),
              )
            }
          >
            确认本页记录
          </button>
        </>
      )}
    </section>
  )
}
export function Task(p: CognitiveTaskProps) {
  return (
    <ObservedTask<Row>
      {...p}
      kind="rapidnaming"
      material={material}
      title="快速连续命名"
      intro="先核对五种熟悉图片，再让学生逐行连续说出图名。由主试记录全页时间和各位置的错误或自纠。"
      example="例如同一幅雨伞图可接受「伞」或「雨伞」。先熟悉图名，再看连续命名。"
      practiceTip="确认图名与读图方向，正式图版每页六行、每行五图。"
      itemOrder={itemOrder}
      renderRound={(item, practice, done) => (
        <Page seed={p.taskContext.randomSeed} item={item} practice={practice} done={done} />
      )}
    />
  )
}
