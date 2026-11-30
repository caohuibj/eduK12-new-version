import { useEffect, useRef, useState } from 'react'
import { durationMs, fixationMs, responseWindowMs, type Stimulus, type Dot, type Side } from './protocol'
export type DotObservation = {
  itemId: string
  fixationAtMs: number
  presentedAtMs: number | null
  hiddenAtMs: number | null
  endAtMs: number
  maxFrameGapMs: number
  frameCount: number
  response: Side | null
  input: 'keyboard' | 'touch' | 'pointer' | null
  premature: boolean
  interrupted: boolean
}
function ArrayPicture({ dots, side }: { dots: Dot[]; side: Side }) {
  return (
    <svg
      viewBox="0 0 128 128"
      data-array-side={side}
      role="img"
      aria-label={side === 'left' ? '左边点阵' : '右边点阵'}
    >
      {dots.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={p.r} fill="currentColor" />
      ))}
    </svg>
  )
}
export function DotTrial({
  s,
  practice,
  keyboardOnly,
  finish,
}: {
  s: Stimulus
  practice: boolean
  keyboardOnly: boolean
  finish: (r: DotObservation) => void
}) {
  const board = useRef<HTMLDivElement>(null),
    dispatch = useRef<(side: Side, input: 'keyboard' | 'touch' | 'pointer') => void>(() => {}),
    done = useRef(finish)
  const [blocked, setBlocked] = useState(false),
    [attempt, setAttempt] = useState(0)
  done.current = finish
  useEffect(() => {
    const el = board.current!
    let phase: 'fixation' | 'array' | 'answer' | 'done' = 'fixation',
      frame = 0,
      timer = 0,
      fixation = performance.now(),
      onset: number | null = null,
      offset: number | null = null,
      lastFrame = 0,
      gap = 0,
      frames = 0,
      early = false
    const duration = practice ? 550 : durationMs
    function fits() {
      const viewport = window.visualViewport
      let x0 = viewport?.offsetLeft ?? 0,
        y0 = viewport?.offsetTop ?? 0
      let x1 = x0 + (viewport?.width ?? window.innerWidth),
        y1 = y0 + (viewport?.height ?? window.innerHeight)
      const clips = (v: string) => /^(auto|hidden|clip|scroll)$/.test(v)
      for (let parent: HTMLElement | null = el; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent)
        const clipX = clips(style.overflowX || style.overflow),
          clipY = clips(style.overflowY || style.overflow)
        if (!clipX && !clipY) continue
        const bounds = parent.getBoundingClientRect()
        if (clipX) {
          const start = bounds.left + parent.clientLeft
          x0 = Math.max(x0, start)
          x1 = Math.min(x1, start + parent.clientWidth)
        }
        if (clipY) {
          const start = bounds.top + parent.clientTop
          y0 = Math.max(y0, start)
          y1 = Math.min(y1, start + parent.clientHeight)
        }
      }
      const panels = Array.from(el.querySelectorAll('svg')).map((p) => p.getBoundingClientRect())
      return (
        panels.length === 2 &&
        panels[0].right <= panels[1].left + 0.5 &&
        panels.every(
          (r) =>
            r.width >= 111.5 &&
            r.height >= 111.5 &&
            Math.abs(r.height - r.width) <= 1 &&
            r.left >= x0 - 0.5 &&
            r.right <= x1 + 0.5 &&
            r.top >= y0 - 0.5 &&
            r.bottom <= y1 + 0.5,
        )
      )
    }
    function finishRow(answer: Side | null, input: DotObservation['input'], interrupted: boolean) {
      if (phase === 'done') return
      phase = 'done'
      el.dataset.stage = 'done'
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      done.current({
        itemId: s.id,
        fixationAtMs: fixation,
        presentedAtMs: onset,
        hiddenAtMs: offset,
        endAtMs: performance.now(),
        maxFrameGapMs: gap,
        frameCount: frames,
        response: answer,
        input,
        interrupted,
        premature: early,
      })
    }
    const lose = () => finishRow(null, null, true),
      hide = () => {
        if (document.hidden) lose()
      }
    const timeout = () => {
      if (offset === null || phase !== 'answer') return
      const remaining = offset + responseWindowMs - performance.now()
      if (remaining > 0) timer = window.setTimeout(timeout, Math.ceil(remaining))
      else finishRow(null, null, false)
    }
    const answer = (side: Side, input: 'keyboard' | 'touch' | 'pointer') => {
      if (phase === 'done') return
      if (phase !== 'answer' || offset === null) {
        early = true
        return
      }
      if (performance.now() - offset >= responseWindowMs) {
        timeout()
        return
      }
      finishRow(side, input, false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (k === 'f' || k === 'j') {
        e.preventDefault()
        answer(k === 'f' ? 'left' : 'right', 'keyboard')
      }
    }
    function present(at: number) {
      if (phase === 'done') return
      if (!fits() || document.hidden) {
        lose()
        return
      }
      onset = at
      lastFrame = at
      frames = 1
      phase = 'array'
      el.dataset.stage = 'array'
      function tick(now: number) {
        if (phase !== 'array' || onset === null) return
        if (!fits() || document.hidden) {
          lose()
          return
        }
        gap = Math.max(gap, now - lastFrame)
        lastFrame = now
        if (now - onset >= duration) {
          phase = 'answer'
          offset = now
          el.dataset.stage = 'answer'
          timer = window.setTimeout(timeout, responseWindowMs)
          return
        }
        frames++
        frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    }
    el.dataset.stage = 'fixation'
    if (!fits()) {
      setBlocked(true)
      return
    }
    setBlocked(false)
    dispatch.current = answer
    frame = requestAnimationFrame((at) => {
      fixation = at
      if (document.hidden) {
        lose()
        return
      }
      timer = window.setTimeout(() => {
        frame = requestAnimationFrame(present)
      }, fixationMs)
    })
    window.addEventListener('keydown', key)
    window.addEventListener('blur', lose)
    window.addEventListener('resize', lose)
    document.addEventListener('visibilitychange', hide)
    return () => {
      phase = 'done'
      dispatch.current = () => {}
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', lose)
      window.removeEventListener('resize', lose)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [s, practice, attempt])
  return (
    <section aria-label="点阵作答" className="dot-ratio-task">
      <div className="dot-ratio-board" ref={board} data-stage="fixation" data-dot-trial="true">
        <ArrayPicture dots={s.left} side="left" />
        <span className="dot-cross" aria-label="中央注视点">
          +
        </span>
        <ArrayPicture dots={s.right} side="right" />
        <span className="dot-answer-prompt">哪边点更多？</span>
      </div>
      {blocked ? (
        <>
          <p>两块点阵需要完整显示。请调大页面、转动设备或换用合适的屏幕，再重新检查。</p>
          <button className="btn-primary" onClick={() => setAttempt((x) => x + 1)}>
            重新检查显示
          </button>
        </>
      ) : (
        <>
          <p>点消失后选择。F 左边，J 右边。</p>
          <div className="dot-ratio-actions">
            {(['left', 'right'] as const).map((side) => (
              <button
                key={side}
                onPointerDown={(e) => {
                  if (!keyboardOnly && e.isPrimary && e.button === 0) {
                    e.preventDefault()
                    dispatch.current(side, e.pointerType === 'touch' ? 'touch' : 'pointer')
                  }
                }}
                onClick={(e) => {
                  if (e.detail === 0) dispatch.current(side, 'keyboard')
                }}
              >
                {side === 'left' ? '左边更多 F' : '右边更多 J'}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
