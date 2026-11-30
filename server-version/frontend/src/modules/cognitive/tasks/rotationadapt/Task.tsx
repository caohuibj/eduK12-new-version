import React, { useEffect, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { DeviceTask, type RoundProps } from '../shared/device-performance/DeviceTask'
import { useInterruption } from '../shared/device-performance/useInterruption'
import { material, movements } from './protocol'
import './reach.css'
type Point = [number, number, number]
type Move = { angle: number; rotation: number; points: Point[] }
function Round({ seed, block, practice, done }: RoundProps) {
  const plan = movements(seed, block, practice)
  const [checked, check] = useState(false),
    [started, start] = useState(false),
    [i, step] = useState(0),
    [error, warn] = useState('')
  const [cursor, show] = useState<[number, number]>([0, 0]),
    [moving, setMoving] = useState(false),
    [feedback, setFeedback] = useState(false)
  const board = useRef<SVGSVGElement>(null),
    moves = useRef<Move[]>([]),
    points = useRef<Point[]>([]),
    active = useRef<number | null>(null),
    pointer = useRef<'mouse' | 'pen'>('mouse'),
    radius = useRef(0),
    origin = useRef(0),
    closed = useRef(false),
    feedbackTimer = useRef(0)
  useEffect(() => () => clearTimeout(feedbackTimer.current), [])
  const target = plan[i],
    angle = (target.angle * Math.PI) / 180
  function finish(status: 'complete' | 'interrupted') {
    if (closed.current) return
    closed.current = true
    clearTimeout(feedbackTimer.current)
    done(
      {
        block,
        status,
        pointer: pointer.current,
        handHidden: true,
        radiusPx: radius.current || 100,
        moves: moves.current,
      },
      status === 'complete',
    )
  }
  useInterruption(started, () => finish('interrupted'))
  function point(e: React.PointerEvent<SVGSVGElement>): Point {
    const rect = e.currentTarget.getBoundingClientRect(),
      r = (rect.width / 2) * 0.7
    return [
      Math.max(0, e.timeStamp - origin.current),
      (e.clientX - rect.left - rect.width / 2) / r,
      -(e.clientY - rect.top - rect.height / 2) / r,
    ]
  }
  function down(e: React.PointerEvent<SVGSVGElement>) {
    if (active.current !== null || feedback || closed.current) return
    if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') {
      warn('请使用鼠标或数位笔。')
      return
    }
    const rect = e.currentTarget.getBoundingClientRect(),
      r = rect.width * 0.35
    if (r < 40 || r > 600 || Math.abs(rect.width - rect.height) > 2) {
      warn('当前显示区域不符合要求。')
      return
    }
    if (moves.current.length && (pointer.current !== e.pointerType || Math.abs(radius.current - r) > 1)) {
      finish('interrupted')
      return
    }
    origin.current = e.timeStamp
    const q = point(e)
    if (Math.hypot(q[1], q[2]) > 0.12) {
      warn('请在中央圆内按下。')
      return
    }
    warn('')
    radius.current = r
    pointer.current = e.pointerType
    active.current = e.pointerId
    e.currentTarget.setPointerCapture(e.pointerId)
    points.current = [q]
    setMoving(true)
    show([0, 0])
  }
  function move(e: React.PointerEvent<SVGSVGElement>) {
    if (active.current !== e.pointerId) return
    const q = point(e),
      last = points.current[points.current.length - 1]
    if (q[0] <= last[0]) return
    const d = Math.hypot(q[1], q[2])
    if (q[0] > 5000 || d > 1.5) {
      finish('interrupted')
      return
    }
    if (q[0] - last[0] < 8 && d < 1) return
    // Keep a bounded path while retaining the centre and the actual crossing.
    if (points.current.length >= 99) points.current = points.current.filter((_, j) => j % 2 === 0)
    points.current.push(q)
    const a = (target.rotation * Math.PI) / 180
    show([q[1] * Math.cos(a) - q[2] * Math.sin(a), q[1] * Math.sin(a) + q[2] * Math.cos(a)])
    if (d < 1) return
    if (points.current.length < 3) {
      finish('interrupted')
      return
    }
    active.current = null
    e.currentTarget.releasePointerCapture(e.pointerId)
    setMoving(false)
    moves.current.push({
      angle: target.angle,
      rotation: target.rotation,
      points: points.current.map((p) => [...p] as Point),
    })
    setFeedback(true)
    feedbackTimer.current = window.setTimeout(() => {
      setFeedback(false)
      if (i === plan.length - 1) {
        finish('complete')
        return
      }
      step(i + 1)
      show([0, 0])
    }, 300)
  }
  if (!started)
    return (
      <section>
        <h2>{practice ? '练习伸向目标' : '准备正式指向'}</h2>
        <p>
          在正中央按住鼠标或数位笔，直线移向目标并越过圆环。每次回到中央重新按下。请用挡板挡住手部，目光看屏幕上的反馈点。
        </p>
        <label>
          <input type="checkbox" checked={checked} onChange={(e) => check(e.target.checked)} />
          输入设备可用，手部已被遮挡
        </label>
        <button className="btn-primary" disabled={!checked} onClick={() => start(true)}>
          显示指向区
        </button>
      </section>
    )
  return (
    <section>
      <h2>从中央移向目标</h2>
      <p>
        第 {i + 1} / {plan.length} 次
      </p>
      <svg
        ref={board}
        aria-label="指向操作区"
        data-reach-ready={!feedback}
        className={'reach-board' + (moving || feedback ? ' moving' : '')}
        viewBox="-100 -100 200 200"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={() => {
          if (active.current !== null) finish('interrupted')
        }}
        onPointerCancel={() => finish('interrupted')}
      >
        <circle cx="0" cy="0" r="70" fill="none" stroke="#64748b" />
        <circle cx={70 * Math.cos(angle)} cy={-70 * Math.sin(angle)} r="7" fill="#176d4a" />
        <circle r="8" fill="none" stroke="currentColor" />
        <circle cx={cursor[0] * 70} cy={-cursor[1] * 70} r="3" fill="#243d88" />
      </svg>
      {error && <p role="alert">{error}</p>}
      <button type="button" onClick={() => finish('interrupted')}>
        记录中断
      </button>
    </section>
  )
}
export function Task(p: CognitiveTaskProps) {
  return (
    <DeviceTask
      {...p}
      kind="rotationadapt"
      material={material}
      title="视觉反馈旋转适应"
      instruction="遮挡手部，从中心伸向目标。屏幕显示的反馈会在部分尝试中改变，随后恢复。"
      example="先看目标在中央哪一侧，再按住从中心向目标移动。"
      hint="使用同一鼠标或数位笔及桌面位置，练习四个方向。"
      Round={Round}
    />
  )
}
