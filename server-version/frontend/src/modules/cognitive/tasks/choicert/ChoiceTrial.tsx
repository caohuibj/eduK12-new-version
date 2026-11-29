import { useEffect, useRef } from 'react'
import { captureFrameTimingOnset, resolveEventResponseTimestamp, type CognitiveTimingOnset } from '../../core/response-timing'
import { activeKeys, icons, responseKeys, windowMs, type ResponseKey, type Stimulus } from './protocol'
import './choice.css'

export type Observation = Stimulus & {
  fixationAtMs: number; targetAtMs: number; endAtMs: number
  answer: { key: ResponseKey; input: 'keyboard'|'touch'|'pointer'; atMs: number } | null
  premature: boolean
  interrupted: boolean
}
export function Shape({ code }: { code: ResponseKey }) {
  return <span className={'choice-rt-shape choice-rt-shape--' + code} aria-label={icons[code]} role="img" />
}
function KeyLegend({ code }: { code: ResponseKey }) {
  return <><Shape code={code}/><span>{icons[code]}</span><span>{code}</span></>
}

export function ChoiceTrial({ stimulus, practice, keyboardOnly, onFinish }: {
  stimulus: Stimulus; practice: boolean; keyboardOnly: boolean; onFinish: (row: Observation) => void
}) {
  const board = useRef<HTMLDivElement>(null)
  const done = useRef(onFinish)
  done.current = onFinish
  const respond = useRef<(key:ResponseKey, mode:'keyboard'|'pointer'|'touch', time:number)=>void>(() => {})
  useEffect(() => {
    const el = board.current!
    let phase: 'waiting'|'target'|'done' = 'waiting', onset: CognitiveTimingOnset | null = null
    let frame = 0, timer = 0, start = 0, targetAtMs = 0, premature = false, interrupted = document.hidden
    const limit = practice ? 4000 : windowMs
    function release(answer: Observation['answer']) {
      if (phase === 'done') return
      phase = 'done'
      el.dataset.choiceStage = 'done'
      window.clearTimeout(timer)
      done.current({ ...stimulus, fixationAtMs: start, targetAtMs, endAtMs: Math.max(performance.now(), answer?.atMs ?? 0), answer, premature, interrupted })
    }
    el.dataset.choiceStage = 'waiting'
    frame = requestAnimationFrame(at => {
      start = at
      timer = window.setTimeout(() => {
        frame = requestAnimationFrame(at => {
          targetAtMs = at
          const clock = captureFrameTimingOnset(at)
          if (clock.ok) onset = clock.onset
          else interrupted = true
          phase = 'target'
          el.dataset.choiceStage = 'target'
          const timeout = () => {
            const remaining = at + limit - performance.now()
            if (remaining > 0) timer = window.setTimeout(timeout, Math.ceil(remaining))
            else release(null)
          }
          timeout()
        })
      }, stimulus.foreperiodMs)
    })
    respond.current = (key,input,at) => {
      if (phase === 'done' || !activeKeys(stimulus.condition).includes(key)) return
      if (phase === 'waiting') { premature = true; return }
      if (!onset) { interrupted = true; return }
      const timing = resolveEventResponseTimestamp(at, onset)
      if (!timing.ok) { interrupted = true; return }
      if (timing.rtMs < limit) release({ key, input, atMs: timing.responsePerfMs })
    }
    const keydown = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
      const key = event.key.toUpperCase() as ResponseKey
      if (!activeKeys(stimulus.condition).includes(key)) return
      event.preventDefault()
      respond.current(key, 'keyboard', event.timeStamp)
    }
    const interrupt = () => { interrupted = true }
    const visibility = () => { if (document.hidden) interrupt() }
    window.addEventListener('keydown', keydown)
    window.addEventListener('blur', interrupt)
    window.addEventListener('resize', interrupt)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      phase = 'done'; respond.current = () => {}
      cancelAnimationFrame(frame); window.clearTimeout(timer)
      window.removeEventListener('keydown',keydown)
      window.removeEventListener('blur',interrupt); window.removeEventListener('resize',interrupt)
      document.removeEventListener('visibilitychange',visibility)
    }
  }, [stimulus, practice])
  return <div className="choice-rt">
    <p>{stimulus.condition === 2 ? '二选 · 圆形或菱形' : '四选 · 四种形状'}</p>
    <div className="choice-rt-stage" ref={board} data-choice-stage="waiting" data-choice-target={stimulus.target}>
      <span className="choice-rt-cross" aria-label="等待">+</span><span className="choice-rt-target"><Shape code={stimulus.target}/></span>
    </div>
    <div className="choice-rt-actions">{responseKeys.map(key => <div key={key}>{activeKeys(stimulus.condition).includes(key) &&
      (keyboardOnly ? <span className="choice-rt-option"><KeyLegend code={key}/></span>
        : <button className="choice-rt-option" type="button" aria-label={icons[key] + ' ' + key} onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0) return
          e.preventDefault(); respond.current(key,e.pointerType === 'touch' ? 'touch' : 'pointer',e.timeStamp)
        }}><KeyLegend code={key}/></button>)}</div>)}</div>
  </div>
}
