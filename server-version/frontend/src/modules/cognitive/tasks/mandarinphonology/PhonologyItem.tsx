import React, { useCallback, useEffect, useRef, useState } from 'react'
import { labels, type Item, type Position } from './protocol'
import { clipUrl } from './clips'
export type Observation = {
  itemId: string
  response: Position | null
  completedPlays: number
  interrupted: boolean
  audible: boolean
  responseMs: number | null
  input: 'touch' | 'pointer' | 'keyboard' | 'assistive' | null
}
const cues = {
  onset: '听音节开头的辅音，找出开头不同的一个。',
  rime: '先不管开头的辅音，找出后面读音不同的一个。',
  tone: '留意声音高低是怎样变化的，找出声调不同的一个。',
}
const options = ['第一个', '第二个', '第三个']

export function PhonologyItem({
  item,
  keyboardOnly,
  onDone,
}: {
  item: Item
  keyboardOnly: boolean
  onDone: (o: Observation) => void
}) {
  const media = useRef<HTMLAudioElement>(null)
  const stage = useRef<'ready' | 'playing' | 'answer' | 'done'>('ready')
  const plays = useRef(0),
    started = useRef(false),
    endedAt = useRef(0)
  const [view, setView] = useState<'ready' | 'playing' | 'answer' | 'error'>('ready')
  const activation = useRef<Observation['input']>(null)
  const done = useRef(onDone)
  done.current = onDone
  const finish = useCallback(
    (
      response: Position | null,
      audible: boolean,
      interrupted: boolean,
      input: Observation['input'] = null,
    ) => {
      if (stage.current === 'done') return
      stage.current = 'done'
      media.current?.pause()
      done.current({
        itemId: item.id,
        response,
        completedPlays: plays.current,
        interrupted,
        audible,
        input,
        responseMs: response === null ? null : Math.max(0, Math.round(performance.now() - endedAt.current)),
      })
    },
    [item.id],
  )
  useEffect(() => {
    const audio = media.current
    const loseFocus = () => {
      if (started.current) finish(null, false, true)
    }
    const visibility = () => {
      if (document.hidden) loseFocus()
    }
    window.addEventListener('blur', loseFocus)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('blur', loseFocus)
      document.removeEventListener('visibilitychange', visibility)
      audio?.pause()
    }
  }, [finish])
  function failed() {
    if (stage.current !== 'playing') return
    if ((media.current?.currentTime ?? 0) > 0) {
      finish(null, false, true)
      return
    }
    stage.current = plays.current ? 'answer' : 'ready'
    setView('error')
  }
  function play() {
    const audio = media.current
    if (!audio || stage.current === 'playing' || stage.current === 'done' || plays.current >= 2) return
    started.current = true
    stage.current = 'playing'
    setView('playing')
    try {
      audio.currentTime = 0
      void audio.play().catch(failed)
    } catch {
      failed()
    }
  }
  function ended() {
    if (stage.current !== 'playing') return
    plays.current++
    endedAt.current = performance.now()
    stage.current = 'answer'
    setView('answer')
  }
  const canAnswer = stage.current === 'answer'
  return (
    <div className="mandarin-item">
      <h3>{labels[item.condition]}辨别</h3>
      <p>{cues[item.condition]}</p>
      <audio ref={media} preload="none" src={clipUrl(item.id)} onEnded={ended} onError={failed} />
      {view === 'playing' ? (
        <>
          <p role="status">正在播放口头提示和三个音节…</p>
          <button type="button" className="mandarin-skip" onClick={() => finish(null, false, true)}>
            播放遇到问题
          </button>
        </>
      ) : (
        <div>
          {view === 'error' && <p role="alert">声音没有播出，请检查音量或耳机后重试。</p>}
          {plays.current < 2 && (
            <button type="button" className="btn-secondary" onClick={play}>
              {view === 'error' ? '重试播放' : plays.current ? '再听一次' : '播放本题'}
            </button>
          )}
        </div>
      )}
      {canAnswer && (
        <>
          <p>哪个音不同？</p>
          <div className="mandarin-options">
            {options.map((label, i) => (
              <button
                key={label}
                type="button"
                className="btn-primary"
                onPointerDown={(e) => {
                  activation.current = e.pointerType === 'touch' ? 'touch' : 'pointer'
                }}
                onPointerCancel={() => {
                  activation.current = null
                }}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') activation.current = 'keyboard'
                }}
                onClick={(e) => {
                  const input = activation.current ?? (e.detail ? 'pointer' : 'assistive')
                  activation.current = null
                  if (stage.current === 'answer' && (!keyboardOnly || input === 'keyboard'))
                    finish((i + 1) as Position, true, false, input)
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {keyboardOnly && <p>请用 Tab 选择位置，再用 Enter 或空格确认。</p>}
        </>
      )}
      {(canAnswer || view === 'error') && (
        <button type="button" className="mandarin-skip" onClick={() => finish(null, false, false)}>
          本题没听清
        </button>
      )}
    </div>
  )
}
