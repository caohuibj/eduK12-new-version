import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Input, Item, Rating, Side } from './protocol'
import { drawPatch, patchSize } from './stimulus'

const ratingLabels = ['猜的', '不太确定', '比较确定', '很确定']
export type RecordRow = {
  stimulusId: string; choice: Side | null; confidence: Rating | null
  exposureMs: number | null; judgmentMs: number | null; confidenceMs: number | null
  choiceInput: Input | null; confidenceInput: Input | null; interrupted: boolean
}
type Step = 'fixation' | 'stimulus' | 'judgment' | 'confidence' | 'done' | 'display-error'
const controlKeys: Record<string, string> = { ArrowLeft: 'left', ArrowRight: 'right', Digit1: '1', Digit2: '2', Digit3: '3', Digit4: '4', Numpad1: '1', Numpad2: '2', Numpad3: '3', Numpad4: '4' }

// A flex/grid parent can keep the field 280px wide while an ancestor clips one of the patches.
function bothPatchesVisible(field: HTMLElement, canvases: NodeListOf<HTMLCanvasElement>) {
  const viewport = window.visualViewport
  const left = viewport?.offsetLeft ?? 0
  const top = viewport?.offsetTop ?? 0
  let x0 = left, x1 = left + (viewport?.width ?? window.innerWidth)
  let y0 = top, y1 = top + (viewport?.height ?? window.innerHeight)
  const clips = (overflow: string) => /^(auto|scroll|hidden|clip)$/.test(overflow)
  for (let box: HTMLElement | null = field; box; box = box.parentElement) {
    const css = getComputedStyle(box)
    const clipX = clips(css.overflowX || css.overflow)
    const clipY = clips(css.overflowY || css.overflow)
    if (!clipX && !clipY) continue
    const bounds = box.getBoundingClientRect()
    const horizontalStart = bounds.left + box.clientLeft
    const verticalStart = bounds.top + box.clientTop
    if (clipX) { x0 = Math.max(x0, horizontalStart); x1 = Math.min(x1, horizontalStart + box.clientWidth) }
    if (clipY) { y0 = Math.max(y0, verticalStart); y1 = Math.min(y1, verticalStart + box.clientHeight) }
  }
  return Array.from(canvases).every(canvas => {
    const r = canvas.getBoundingClientRect()
    // Tolerate only rounding of fractional CSS pixels at a layout edge.
    return r.width >= 127.5 && r.height >= 127.5 && r.left >= x0 - 0.5 && r.right <= x1 + 0.5 &&
      r.top >= y0 - 0.5 && r.bottom <= y1 + 0.5
  })
}

export function PatchPair({ item, onDraw, live = false }: { item: Item; onDraw?: (ok: boolean) => void; live?: boolean }) {
  const frame = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const field = frame.current
    if (!field) return
    const canvases = field.querySelectorAll('canvas')
    const fits = () => field.getBoundingClientRect().width >= 280 && (!live || bothPatchesVisible(field, canvases))
    // Keep both canvases hidden until both writes have succeeded; an unseen item can be retried safely.
    field.style.visibility = 'hidden'
    if (!fits()) { onDraw?.(false); return }
    try {
      for (const [idx, side] of (['left', 'right'] as const).entries()) {
        const ctx = canvases[idx].getContext('2d')
        if (!ctx) { onDraw?.(false); return }
        const image = ctx.createImageData(patchSize, patchSize)
        image.data.set(drawPatch(item, side))
        ctx.putImageData(image, 0, 0)
      }
    } catch { onDraw?.(false); return }
    field.style.visibility = 'visible'
    onDraw?.(true)
    const check = () => {
      if (!fits()) { field.style.visibility = 'hidden'; onDraw?.(false) }
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check)
    observer?.observe(field)
    window.addEventListener('resize', check)
    if (live) {
      window.addEventListener('scroll', check, true)
      window.visualViewport?.addEventListener('resize', check)
      window.visualViewport?.addEventListener('scroll', check)
    }
    return () => {
      observer?.disconnect(); window.removeEventListener('resize', check)
      window.removeEventListener('scroll', check, true)
      window.visualViewport?.removeEventListener('resize', check)
      window.visualViewport?.removeEventListener('scroll', check)
    }
  }, [item, onDraw, live])
  return <div ref={frame} className="pc-patches" role="img" aria-label="左右各一块灰色图案">
    {[0, 1].map(n => <canvas key={n} aria-hidden="true" width={patchSize} height={patchSize} />)}
  </div>
}

export function ConfidenceItem({ item, practice, keyboardOnly, onDone }: {
  item: Item; practice: boolean; keyboardOnly: boolean; onDone: (row: RecordRow) => void
}) {
  const [step, setStep] = useState<Step>('fixation')
  const [drawn, setDrawn] = useState(false)
  const exposed = useRef(false)
  const active = useRef<Step>('fixation')
  const onset = useRef(0)
  const callback = useRef(onDone)
  callback.current = onDone
  const row = useRef<RecordRow>({ stimulusId: item.stimulusId, choice: null, confidence: null, choiceInput: null,
    exposureMs: null, judgmentMs: null, confidenceMs: null, confidenceInput: null, interrupted: false })
  const change = useCallback((next: Step) => {
    active.current = next
    setStep(next)
  }, [])
  const finish = useCallback((interrupted: boolean) => {
    if (active.current === 'done' || active.current === 'display-error') return
    row.current.interrupted = interrupted
    change('done')
    callback.current({ ...row.current })
  }, [change])
  const drawnCallback = useCallback((ok: boolean) => {
    if (active.current !== 'stimulus') return
    if (ok) { exposed.current = true; setDrawn(true) }
    else if (exposed.current) finish(true)
    else change('display-error')
  }, [change, finish])
  useEffect(() => {
    if (step !== 'fixation') return
    const timer = window.setTimeout(() => change('stimulus'), 1000)
    return () => window.clearTimeout(timer)
  }, [step, change])
  useEffect(() => {
    if (step !== 'stimulus' || !drawn) return
    let frame = 0, firstFrame: number | undefined
    const observe = (at: number) => {
      firstFrame ??= at
      if (at - firstFrame < (practice ? 500 : 200)) { frame = requestAnimationFrame(observe); return }
      row.current.exposureMs = Math.round(at - firstFrame)
      onset.current = performance.now()
      change('judgment')
    }
    frame = requestAnimationFrame(observe)
    return () => cancelAnimationFrame(frame)
  }, [step, drawn, practice, change])
  const activate = useCallback((target: string, input: Input) => {
    if (keyboardOnly && input !== 'keyboard') return
    const phase = active.current
    if (phase !== 'judgment' && phase !== 'confidence') return
    if (target === 'skip') { finish(false); return }
    const now = performance.now()
    if (phase === 'judgment' && (target === 'left' || target === 'right')) {
      row.current.choice = target
      row.current.choiceInput = input
      row.current.judgmentMs = Math.max(0, Math.round(now - onset.current))
      onset.current = now
      change('confidence')
    } else if (phase === 'confidence' && ['1','2','3','4'].includes(target)) {
      row.current.confidence = Number(target) as Rating
      row.current.confidenceInput = input
      row.current.confidenceMs = Math.max(0, Math.round(now - onset.current))
      finish(false)
    }
  }, [keyboardOnly, change, finish])
  useEffect(() => {
    const held = new Map<string, { target: string; phase: Step; clean: boolean }>()
    const keyTarget = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      if (controlKeys[event.code]) return controlKeys[event.code]
      if (event.code === 'Enter' || event.code === 'Space') return (event.target as HTMLElement)?.closest?.('button')?.dataset.response
    }
    const down = (event: KeyboardEvent) => {
      const target = keyTarget(event)
      if (!target) return
      event.preventDefault()
      if (event.repeat || held.has(event.code)) return
      const clean = !held.size
      if (!clean) held.forEach(h => { h.clean = false })
      held.set(event.code, { target, phase: active.current, clean })
    }
    const up = (event: KeyboardEvent) => {
      const h = held.get(event.code)
      if (!h) return
      held.delete(event.code)
      event.preventDefault()
      if (h.clean && h.phase === active.current && h.target === keyTarget(event)) activate(h.target, 'keyboard')
    }
    const interrupt = () => { held.clear(); finish(true) }
    const visibility = () => { if (document.hidden) interrupt() }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', interrupt)
    document.addEventListener('visibilitychange', visibility)
    visibility()
    return () => {
      window.removeEventListener('keydown', down); window.removeEventListener('keyup', up)
      window.removeEventListener('blur', interrupt); document.removeEventListener('visibilitychange', visibility)
    }
  }, [activate, finish])
  const pointer = useRef<{ target: string; input: Input } | null>(null)
  function button(target: string, label: string, className = 'btn-secondary') {
    return <button key={target} type="button" data-response={target} className={className} onPointerDown={e => {
      pointer.current = e.isPrimary === false ? null : { target, input: e.pointerType === 'touch' ? 'touch' : 'pointer' }
    }} onPointerCancel={() => { pointer.current = null }} onClick={e => {
      const origin = pointer.current
      pointer.current = null
      if (origin && origin.target !== target) return
      activate(target, origin?.input ?? (e.detail ? 'pointer' : 'assistive'))
    }}>{label}</button>
  }
  return <div className={'pc-trial' + (keyboardOnly ? ' pc-keyboard-only' : '')}>
    {step === 'fixation' && <div className="pc-field" aria-label="请注视中央十字"><span aria-hidden="true">+</span></div>}
    {step === 'stimulus' && <div className="pc-field"><PatchPair item={item} onDraw={drawnCallback} live /></div>}
    {step === 'judgment' && <><h3>哪一边有竖条纹？</h3><div className="pc-options">{button('left','左边')}{button('right','右边')}</div></>}
    {step === 'confidence' && <><h3>对刚才的判断有多大把握？</h3><div className="pc-options">{ratingLabels.map((label, i) => button(String(i + 1), (i + 1) + ' · ' + label))}</div></>}
    {(step === 'judgment' || step === 'confidence') && button('skip', step === 'judgment' ? '跳过本题' : '跳过信心', 'pc-skip')}
    {keyboardOnly && (step === 'judgment' || step === 'confidence') && <p>本次请用键盘，{step === 'judgment' ? '按左右方向键选择位置。' : '按数字 1 至 4 选择把握。'}</p>}
    {step === 'display-error' && <><p role="alert">本题图案尚未显示。请将图案区移到屏幕中央，必要时横屏或扩大窗口，再重新检查显示。</p>
      <button type="button" className="btn-secondary" onClick={() => change('fixation')}>重新检查显示</button></>}
  </div>
}
