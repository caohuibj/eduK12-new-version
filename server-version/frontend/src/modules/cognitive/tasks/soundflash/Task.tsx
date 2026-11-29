import React, { useEffect, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { DeviceTask, type RoundProps } from '../shared/device-performance/DeviceTask'
import { openClock, type SoundClock } from '../shared/device-performance/audio-clock'
import { useInterruption } from '../shared/device-performance/useInterruption'
import { material, conditions, gapMs } from './protocol'
import './flash.css'
type EventRow = {
  flashes: number
  beeps: number
  scheduled: number
  audio: number[]
  visual: { on: number; off: number }[]
  answer: 0 | 1 | 2 | null
  responded: number | null
}
function HearingCheck({ target, passed }: { target: number; passed: () => void }) {
  const [phase, set] = useState<'ready' | 'playing' | 'answer'>('ready'),
    [msg, warn] = useState('')
  const timer = useRef(0),
    audio = useRef<SoundClock | null>(null),
    live = useRef(true),
    pending = useRef(false)
  function stop() {
    clearTimeout(timer.current)
    audio.current?.stop()
    pending.current = false
  }
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      stop()
    }
  }, [])
  useInterruption(phase === 'playing', () => {
    stop()
    set('ready')
    warn('试听中断，请重听。')
  })
  async function play() {
    if (pending.current) return
    pending.current = true
    set('playing')
    warn('')
    try {
      const clock = await openClock()
      if (!live.current || !pending.current) {
        clock.stop()
        return
      }
      audio.current = clock
      const start = performance.now() + 300
      for (let i = 0; i < target; i++) clock.tone(start + 250 * i, 40)
      timer.current = window.setTimeout(
        () => {
          pending.current = false
          set('answer')
        },
        500 + 250 * target,
      )
    } catch {
      stop()
      if (live.current) {
        set('ready')
        warn('未能播放，请检查本机声音输出。')
      }
    }
  }
  return (
    <section>
      <h2>检查声音输出</h2>
      <p>先只听声音，不呈现闪光。听完后选择听到的次数。</p>
      {msg && <p role="status">{msg}</p>}
      {phase === 'answer' ? (
        [1, 2].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => {
              if (n === target) {
                passed()
                return
              }
              set('ready')
              warn('请核对扬声器、系统音量和环境噪声，再试听。')
            }}
          >
            听到 {n} 声
          </button>
        ))
      ) : (
        <button
          type="button"
          className="btn-primary"
          disabled={phase === 'playing'}
          onClick={() => void play()}
        >
          试听提示音
        </button>
      )}
    </section>
  )
}
function Round({ seed, block, practice, done }: RoundProps) {
  const [heard, confirmHearing] = useState(!practice)
  const plan = conditions(seed, block, practice),
    [phase, set] = useState<'ready' | 'show' | 'answer' | 'rest'>('ready'),
    [i, step] = useState(0),
    [message, warn] = useState('')
  const dot = useRef<HTMLSpanElement>(null),
    clock = useRef<SoundClock | null>(null),
    frame = useRef(0),
    timer = useRef(0),
    live = useRef(true),
    closed = useRef(false),
    opening = useRef(false)
  const first = useRef(0),
    current = useRef<EventRow | null>(null),
    rows = useRef<EventRow[]>([])
  function stop() {
    cancelAnimationFrame(frame.current)
    clearTimeout(timer.current)
    clock.current?.stop()
    if (dot.current) dot.current.style.opacity = '0'
  }
  function finish(status: 'complete' | 'interrupted') {
    if (closed.current || !clock.current) return
    closed.current = true
    stop()
    const passes =
      rows.current.some((x) => x.flashes === x.answer) && rows.current.every((x) => x.answer !== null)
    done({ block, status, clock: clock.current.facts, events: rows.current }, status === 'complete' && passes)
  }
  useInterruption(phase === 'show' || phase === 'answer' || phase === 'rest', () => finish('interrupted'))
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      stop()
    }
  }, [])
  async function start() {
    if (opening.current) return
    opening.current = true
    warn('')
    try {
      if (!clock.current) clock.current = await openClock()
      if (!live.current) {
        stop()
        return
      }
      const sound = clock.current
      if (sound.context.state !== 'running') throw Error('声音输出已暂停。')
      if (!first.current) first.current = performance.now()
      const zero = first.current,
        startAt = performance.now() + 350,
        cond = plan[i]
      const row: EventRow = {
        ...cond,
        scheduled: startAt - zero,
        audio: [],
        visual: [],
        answer: null,
        responded: null,
      }
      for (let j = 0; j < cond.beeps; j++) row.audio.push(sound.tone(startAt + j * gapMs, 10) - zero)
      current.current = row
      set('show')
      let next = 0,
        visible = false
      function renderFrame(time: number) {
        if (!live.current || closed.current) return
        if (sound.context.state !== 'running' || !dot.current) {
          finish('interrupted')
          return
        }
        if (visible) {
          dot.current.style.opacity = '0'
          row.visual[next].off = time - zero
          next++
          visible = false
        } else if (next < cond.flashes && time >= startAt + next * gapMs) {
          dot.current.style.opacity = '1'
          row.visual.push({ on: time - zero, off: time - zero })
          visible = true
        }
        if (!visible && time >= startAt + 260 && next === cond.flashes) {
          set('answer')
          return
        }
        frame.current = requestAnimationFrame(renderFrame)
      }
      frame.current = requestAnimationFrame(renderFrame)
    } catch (e) {
      if (rows.current.length) {
        finish('interrupted')
        return
      }
      stop()
      warn((e as Error).message)
      set('ready')
    } finally {
      opening.current = false
    }
  }
  function answer(value: 0 | 1 | 2 | null) {
    const row = current.current
    if (!row) return
    current.current = null
    row.answer = value
    row.responded = value === null ? null : performance.now() - first.current
    rows.current.push(row)
    if (i === plan.length - 1) {
      finish('complete')
      return
    }
    set('rest')
    timer.current = window.setTimeout(() => {
      step(i + 1)
      set('ready')
    }, 1800)
  }
  if (!heard)
    return (
      <HearingCheck target={1 + (conditions(seed, block)[0].beeps % 2)} passed={() => confirmHearing(true)} />
    )
  return (
    <section>
      <h2>{practice ? '练习数闪光' : '报告闪光数量'}</h2>
      <p>
        注视中央标记，数出实际看到的闪光。即使听到声音，也只回答闪光数。第 {i + 1} / {plan.length} 题。
      </p>
      <div className="flash-field">
        <span className="fixation">+</span>
        <span ref={dot} className="flash-dot" aria-hidden="true" />
      </div>
      {message && <p role="alert">{message}</p>}
      {phase === 'ready' ? (
        <button type="button" className="btn-primary" onClick={() => void start()}>
          呈现声光
        </button>
      ) : phase === 'answer' ? (
        <div>
          {([0, 1, 2] as const).map((n) => (
            <button key={n} type="button" onClick={() => answer(n)}>
              {n} 次
            </button>
          ))}
          <button type="button" onClick={() => answer(null)}>
            无法判断
          </button>
        </div>
      ) : (
        <p role="status">{phase === 'show' ? '请注视中央' : '下一题准备中'}</p>
      )}
      {clock.current && (
        <button type="button" onClick={() => finish('interrupted')}>
          记录中断
        </button>
      )}
    </section>
  )
}
export function Task(p: CognitiveTaskProps) {
  return (
    <DeviceTask
      {...p}
      kind="soundflash"
      material={material}
      title="声诱发闪光整合"
      instruction="注视中央，报告附近的小圆点闪了零次、一次或两次。声音数量可能不同。每题最多两次小范围闪光，可以中断。"
      example="听到两声却只看见一次闪光时，请选择一次。"
      hint="固定设备和观看距离；练习中分别检查视觉与声音呈现。"
      Round={Round}
    />
  )
}
