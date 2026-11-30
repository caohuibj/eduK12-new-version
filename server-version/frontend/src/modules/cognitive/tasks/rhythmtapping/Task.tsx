import React, { useEffect, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { DeviceTask, type RoundProps } from '../shared/device-performance/DeviceTask'
import { openClock, type SoundClock } from '../shared/device-performance/audio-clock'
import { useInterruption } from '../shared/device-performance/useInterruption'
import { material, periodFor, paced, silent } from './protocol'
function Round({ seed, block, practice, done }: RoundProps) {
  const [running, run] = useState(false),
    [error, warn] = useState(''),
    [busy, spin] = useState(false)
  const clock = useRef<SoundClock | null>(null),
    origin = useRef(0),
    taps = useRef<number[]>([]),
    beats = useRef<number[]>([]),
    timer = useRef(0),
    live = useRef(true)
  const p = practice ? 500 : periodFor(seed, block),
    toneN = practice ? 4 : paced,
    quietN = practice ? 4 : silent
  function finish(status: 'complete' | 'interrupted') {
    const audio = clock.current
    if (!audio) return
    clock.current = null
    audio.stop()
    clearTimeout(timer.current)
    run(false)
    const end = performance.now() - origin.current
    const matched = (i: number) => taps.current.some((t) => Math.abs(t - beats.current[0] - i * p) < p * 0.45)
    done(
      { block, status, period: p, beats: beats.current, taps: taps.current, ended: end, clock: audio.facts },
      status === 'complete' && [1, 2, 3].some(matched) && [4, 5, 6, 7].some(matched),
    )
  }
  const end = useRef(finish)
  end.current = finish
  useInterruption(running, () => end.current('interrupted'))
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      clock.current?.stop()
      clearTimeout(timer.current)
    }
  }, [])
  useEffect(() => {
    if (!running) return
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return
      e.preventDefault()
      if (taps.current.length >= 128) {
        end.current('interrupted')
        return
      }
      const t = e.timeStamp - origin.current
      if (t >= 0 && (!taps.current.length || t > taps.current[taps.current.length - 1])) taps.current.push(t)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [running])
  async function start() {
    if (busy || clock.current) return
    spin(true)
    warn('')
    try {
      const audio = await openClock()
      if (!live.current) {
        audio.stop()
        return
      }
      clock.current = audio
      origin.current = performance.now()
      taps.current = []
      beats.current = Array.from(
        { length: toneN },
        (_, i) => audio.tone(origin.current + 450 + i * p, 35) - origin.current,
      )
      run(true)
      timer.current = window.setTimeout(
        () => end.current(audio.context.state === 'running' ? 'complete' : 'interrupted'),
        450 + (toneN + quietN - 0.45) * p,
      )
    } catch (e) {
      clock.current?.stop()
      clock.current = null
      warn((e as Error).message)
    } finally {
      if (live.current) spin(false)
    }
  }
  return (
    <section>
      <h2>{running ? '跟拍并继续敲击' : practice ? '练习跟拍' : '准备跟拍'}</h2>
      <p>
        {running
          ? '听到声音时按空格。声音停止后继续，直到本组自动结束。'
          : '使用实体键盘，把手指放在空格键上。请在安静环境先确认音量。'}
      </p>
      {error && <p role="alert">{error}</p>}
      {running ? (
        <button type="button" onClick={() => finish('interrupted')}>
          记录中断
        </button>
      ) : (
        <button className="btn-primary" type="button" disabled={busy} onClick={() => void start()}>
          开始播放节拍
        </button>
      )}
    </section>
  )
}
export function Task(p: CognitiveTaskProps) {
  return (
    <DeviceTask
      {...p}
      kind="rhythmtapping"
      material={material}
      title="节拍同步与继续敲击"
      instruction="先跟随声音每拍按一次空格，声音撤去后，用相同的速度继续。正式每组有声和无声各八拍。"
      example="如果声音每半秒响一次，在声音停后仍每半秒敲一下。"
      hint="练习需要在有声与无声阶段都按键。报告会注明软件时间估计及采样数。"
      Round={Round}
    />
  )
}
