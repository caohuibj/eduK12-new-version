import React, { useEffect, useRef } from 'react'
import { captureFrameTimingOnset, resolveEventResponseTimestamp, type CognitiveTimingOnset } from '../../core/response-timing'
import { formalTiming, practiceTiming, type Direction, type Stimulus } from './protocol'
import './ant.css'

type Input = 'pointer' | 'touch' | 'keyboard'
type Response = { direction: Direction; input: Input; atMs: number }
export interface Observation extends Stimulus {
  cueOnMs: number; cueOffMs: number; targetOnMs: number; targetOffMs: number; endMs: number
  answer: Response | null; premature: boolean; interrupted: boolean
}

export function arrows(t: Pick<Stimulus, 'flanker' | 'direction'>): string {
  const center = t.direction === 'left' ? '←' : '→'
  const flank = t.flanker === 'congruent' ? center : center === '←' ? '→' : '←'
  return t.flanker === 'neutral' ? center : [flank, flank, center, flank, flank].join(' ')
}
export const directionName = (d: Direction) => d === 'left' ? '左' : '右'

export function AntTrial({ stimulus, practice, keyboardOnly, onFinish }: {
  stimulus: Stimulus; practice: boolean; keyboardOnly: boolean; onFinish: (t: Observation) => void
}) {
  const board = useRef<HTMLDivElement>(null)
  const finish = useRef(onFinish)
  finish.current = onFinish
  const press = useRef<(d: Direction, source: Input, at: number) => void>(() => {})
  useEffect(() => {
    const el = board.current!
    const timing = practice ? practiceTiming : formalTiming
    let origin = 0
    let onset: CognitiveTimingOnset | null = null
    let stage: 'fixation' | 'cue' | 'gap' | 'target' | 'tail' | 'done' = 'fixation'
    let frame = 0
    let timer = 0
    let disposed = false
    const record: Observation = { ...stimulus, cueOnMs: 0, cueOffMs: 0, targetOnMs: 0, targetOffMs: 0, endMs: 0,
      answer: null, interrupted: document.hidden, premature: false }
    const interrupt = () => { record.interrupted = true }
    const onHidden = () => { if (document.hidden) interrupt() }
    const paint = (value: typeof stage) => { stage = value; el.dataset.antStage = value }
    // Mutate the already-mounted stimulus on the scheduled animation frame.
    // React state batching must not move the displayed change away from its recorded frame.
    const nextFrame = (work: (frameMs: number) => void) => {
      frame = window.requestAnimationFrame(at => { if (!disposed) work(at) })
    }
    const waitUntil = (at: number, work: (frameMs: number) => void) => {
      timer = window.setTimeout(() => nextFrame(work), Math.max(0, at - performance.now()))
    }
    const end = (at: number) => {
      record.endMs = at - origin
      paint('done')
      finish.current(record)
    }
    const removeTarget = (at: number) => {
      if (record.answer && at - origin < record.answer.atMs) { nextFrame(removeTarget); return }
      record.targetOffMs = at - origin
      paint('tail')
      waitUntil(origin + timing.trialMs, end)
    }
    const showTarget = (at: number) => {
      record.targetOnMs = at - origin
      const result = captureFrameTimingOnset(at)
      if (result.ok) onset = result.onset
      else interrupt()
      paint('target')
      waitUntil(at + timing.windowMs, removeTarget)
    }
    const hideCue = (at: number) => {
      record.cueOffMs = at - origin
      paint('gap')
      waitUntil(at + timing.postCueMs, showTarget)
    }
    const showCue = (at: number) => {
      record.cueOnMs = at - origin
      paint('cue')
      waitUntil(at + timing.cueMs, hideCue)
    }
    paint('fixation')
    nextFrame(at => { origin = at; waitUntil(at + stimulus.preCueMs, showCue) })
    press.current = (direction, input, at) => {
      if (stage === 'tail' || stage === 'done' || record.answer) return
      if (stage !== 'target') { record.premature = true; return }
      if (!onset) { interrupt(); return }
      const value = resolveEventResponseTimestamp(at, onset)
      if (!value.ok) { interrupt(); return }
      if (value.rtMs >= timing.windowMs) return
      record.answer = { direction, input, atMs: value.responsePerfMs - origin }
      window.clearTimeout(timer)
      window.cancelAnimationFrame(frame)
      nextFrame(removeTarget)
    }
    const key = (e: KeyboardEvent) => {
      if (e.repeat || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
      e.preventDefault()
      press.current(e.key === 'ArrowLeft' ? 'left' : 'right', 'keyboard', e.timeStamp)
    }
    window.addEventListener('keydown', key)
    window.addEventListener('blur', interrupt)
    window.addEventListener('resize', interrupt)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      disposed = true
      press.current = () => {}
      window.clearTimeout(timer)
      window.cancelAnimationFrame(frame)
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', interrupt)
      window.removeEventListener('resize', interrupt)
      document.removeEventListener('visibilitychange', onHidden)
    }
  }, [stimulus, practice])

  return <>
    <div className="ant-board" data-ant-stage="fixation" data-ant-direction={stimulus.direction} ref={board}
      role="img" aria-label="注视十字，在上方或下方寻找目标行">
      {(['top', 'bottom'] as const).map(pos => <div key={pos} className={'ant-slot ant-' + pos}>
        {(stimulus.cue === 'double' || (stimulus.cue === 'spatial_valid' && stimulus.location === pos)) && <span className="ant-cue">✳</span>}
        {stimulus.location === pos && <span className="ant-target" data-ant-location={pos}>{arrows(stimulus)}</span>}
      </div>)}
      <div className="ant-slot ant-middle">
        <span className={stimulus.cue === 'central' ? 'ant-center-cross' : ''}>+</span>
        {stimulus.cue === 'central' && <span className="ant-cue">✳</span>}
      </div>
    </div>
    {!keyboardOnly && <div className="ant-actions">
      {(['left', 'right'] as const).map(d =>
        <button type="button" key={d} className="btn-secondary" onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0) return
          e.preventDefault()
          press.current(d, e.pointerType === 'touch' ? 'touch' : 'pointer', e.timeStamp)
        }}>{d === 'left' ? '← 左' : '右 →'}</button>)}
    </div>}
  </>
}
