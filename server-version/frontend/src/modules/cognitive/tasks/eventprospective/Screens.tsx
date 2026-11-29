import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { actions, badges, fillerNumbers, retentionMs, type Action, type Badge, type Shape } from './protocol'
import './eventprospective.css'

const glyphs: Record<Badge, string> = { 星星: '★', 月牙: '☾', 小花: '✿', 太阳: '☀' }
export interface Observation {
  action: Action | null
  onset: number
  ended: number
  input: 'keyboard' | 'button' | null
  interrupted: boolean
}
export interface IntervalRecord {
  elapsedMs: number
  fillerAnswers: string[]
  interrupted: boolean
}
function useLossOfFocus(onLoss: () => void) {
  const latest = useRef(onLoss)
  latest.current = onLoss
  useEffect(() => {
    const lose = () => latest.current()
    const visibility = () => {
      if (document.hidden) lose()
    }
    window.addEventListener('blur', lose)
    document.addEventListener('visibilitychange', visibility)
    if (document.hidden) lose()
    return () => {
      window.removeEventListener('blur', lose)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])
}
export function CardFace({ shape, badge }: { shape: Shape; badge: Badge }) {
  return (
    <div className="prospective-card" aria-label={shape + '，徽记' + badge}>
      <span className="prospective-shape" aria-hidden="true">
        {shape === '圆形' ? '●' : '■'}
      </span>
      <span className="prospective-badge">
        <span aria-hidden="true">{glyphs[badge]}</span> {badge}
      </span>
    </div>
  )
}
export function CardScreen({
  shape,
  badge,
  special,
  keyboardOnly,
  onDone,
}: {
  shape: Shape
  badge: Badge
  special: boolean
  keyboardOnly: boolean
  onDone: (row: Observation) => void
}) {
  const onset = useRef(0),
    sent = useRef(false)
  const [lost, setLost] = useState(false)
  useLayoutEffect(() => {
    onset.current = performance.now()
  }, [])
  useLossOfFocus(() => setLost(true))
  function submit(action: Action | null, input: Observation['input'], interrupted = false) {
    if (sent.current || (lost && !interrupted)) return
    sent.current = true
    onDone({ action, onset: onset.current, ended: performance.now(), input, interrupted })
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || lost) return
      if (e.code === 'Space' && (e.target as HTMLElement)?.closest('button')) return
      const value =
        e.code === 'KeyF'
          ? '圆形'
          : e.code === 'KeyJ'
            ? '方形'
            : e.code === 'Space' && special
              ? '特别键'
              : null
      if (value) {
        e.preventDefault()
        submit(value, 'keyboard')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  if (lost)
    return (
      <div className="prospective-panel">
        <h2>这一张已中断</h2>
        <p>准备好后继续。这张卡从计分中排除。</p>
        <button onClick={() => submit(null, null, true)}>继续测验</button>
      </div>
    )
  return (
    <div className="prospective-panel">
      <h2>给卡片分类</h2>
      <CardFace shape={shape} badge={badge} />
      <div className="prospective-actions">
        {actions.slice(0, special ? 3 : 2).map((a, i) => (
          <button
            key={a}
            aria-label={a}
            onClick={(e) => {
              if (!keyboardOnly || e.detail === 0) submit(a, e.detail === 0 ? 'keyboard' : 'button')
            }}
          >
            {a}
            <kbd>{['F', 'J', '空格'][i]}</kbd>
          </button>
        ))}
      </div>
      <button onClick={() => submit(null, null)}>跳过这张</button>
    </div>
  )
}
export function Retention({ onDone }: { onDone: (record: IntervalRecord) => void }) {
  const start = useRef(performance.now()),
    interrupted = useRef(document.hidden),
    sent = useRef(false)
  const [answers, setAnswers] = useState<string[]>([]),
    [elapsed, setElapsed] = useState(false)
  useLossOfFocus(() => {
    interrupted.current = true
  })
  useEffect(() => {
    const timer = window.setTimeout(() => setElapsed(true), retentionMs)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div className="prospective-panel">
      <h2>单双数小游戏</h2>
      {answers.length < fillerNumbers.length ? (
        <>
          <p>这个数是单数还是双数？</p>
          <strong className="prospective-number">{fillerNumbers[answers.length]}</strong>
          <div className="prospective-actions">
            {['单数', '双数'].map((a) => (
              <button key={answers.length + a} onClick={() => setAnswers([...answers, a])}>
                {a}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <p>{elapsed ? '准备好后继续给图形分类。' : '稍等片刻，接着回到卡片。'}</p>
          <button
            disabled={!elapsed}
            onClick={() => {
              const elapsedMs = performance.now() - start.current
              if (sent.current || elapsedMs < retentionMs) return
              sent.current = true
              onDone({ elapsedMs, fillerAnswers: answers, interrupted: interrupted.current })
            }}
          >
            回到卡片
          </button>
        </>
      )}
    </div>
  )
}
export function Probe({ onDone }: { onDone: (raw: Record<string, unknown>) => void }) {
  const [badge, setBadge] = useState<Badge | '记不清' | null>(null),
    [lost, setLost] = useState(false)
  const sent = useRef(false)
  useLossOfFocus(() => setLost(true))
  function done(action: Action | '记不清' | null) {
    if (sent.current) return
    sent.current = true
    onDone({ kind: 'probe', badge: lost ? null : badge, action, interrupted: lost })
  }
  return (
    <div className="prospective-panel">
      {lost ? (
        <>
          <h2>回顾已中断</h2>
          <button onClick={() => done(null)}>结束回顾</button>
        </>
      ) : badge === null ? (
        <>
          <h2>刚才约定的是哪一个徽记？</h2>
          <div className="prospective-actions">
            {([...badges, '记不清'] as const).map((b) => (
              <button key={b} onClick={() => setBadge(b)}>
                {b}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <h2>看到约定徽记时，要选择哪一个行动？</h2>
          <div className="prospective-actions">
            {([...actions, '记不清'] as const).map((a) => (
              <button key={a} onClick={() => done(a)}>
                {a}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
