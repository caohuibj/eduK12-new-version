import React, { useEffect, useRef, useState } from 'react'
import { audioUrl } from './protocol'

export interface StoryAnswer {
  itemId: string
  choice: 'A' | 'B' | 'C' | null
}
export interface OralRecord {
  storyId: string
  delivery: 'complete' | 'interrupted'
  finishedClips: string[]
  answers: StoryAnswer[]
}
const keys = ['A', 'B', 'C'] as const
const explanations = [
  '门打开时，风吹落的是最上面的一张画。',
  '小林开头准备把画拿给大家看。',
  '画上多了铅笔盒，所以第二次开门时画留在了桌上。',
]
export function StoryRound({ id, onDone }: { id: string; onDone: (row: OralRecord) => void }) {
  const practice = id === 'P'
  const [position, setPosition] = useState(0)
  const [phase, setPhase] = useState<'ready' | 'playing' | 'answer' | 'feedback' | 'error'>('ready')
  const [feedback, setFeedback] = useState('')
  const [record, setRecord] = useState<OralRecord>({
    storyId: id,
    delivery: 'complete',
    finishedClips: [],
    answers: [],
  })
  const active = useRef(false),
    closed = useRef(false),
    operating = useRef(false)
  const sound = useRef<HTMLAudioElement>(null)
  const last = useRef({ onDone, record })
  last.current = { onDone, record }
  const clip = position === 0 ? id : id + '-' + position
  function interrupt() {
    if (closed.current) return
    closed.current = true
    sound.current?.pause()
    last.current.onDone({ ...last.current.record, delivery: 'interrupted' })
  }
  useEffect(() => {
    const blur = () => {
      if (active.current) interrupt()
    }
    const visibility = () => {
      if (document.hidden) blur()
    }
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', visibility)
    const element = sound.current
    return () => {
      element?.pause()
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])
  function play() {
    if (closed.current || operating.current || !sound.current) return
    operating.current = true
    active.current = true
    setPhase('playing')
    void sound.current.play().catch(() => {
      if (!closed.current) {
        if ((sound.current?.currentTime ?? 0) > 0) {
          interrupt()
          return
        }
        operating.current = false
        setPhase('error')
      }
    })
  }
  function ended() {
    if (closed.current || !operating.current) return
    operating.current = false
    setRecord((r) => ({ ...r, finishedClips: [...r.finishedClips, clip] }))
    if (position === 0) {
      setPosition(1)
      setPhase('ready')
    } else setPhase('answer')
  }
  function next(row: OralRecord) {
    if (position === 3) {
      closed.current = true
      onDone(row)
    } else {
      setPosition((p) => p + 1)
      setPhase('ready')
    }
  }
  function answer(choice: StoryAnswer['choice']) {
    if (phase !== 'answer' || closed.current || operating.current) return
    const row = { ...record, answers: [...record.answers, { itemId: clip, choice }] }
    setRecord(row)
    if (practice) {
      setFeedback((choice === keys[position - 1] ? '答对了。' : '再听听为什么。') + explanations[position - 1])
      setPhase('feedback')
    } else next(row)
  }
  return (
    <section aria-label={practice ? '故事练习' : '正式故事'}>
      <h2>{position === 0 ? '听故事' : '第 ' + position + ' 题'}</h2>
      <audio
        key={clip}
        ref={sound}
        src={audioUrl(clip)}
        preload="auto"
        onEnded={ended}
        onError={() => {
          if (!closed.current) {
            if ((sound.current?.currentTime ?? 0) > 0) {
              interrupt()
              return
            }
            operating.current = false
            setPhase('error')
          }
        }}
      />
      {(phase === 'ready' || phase === 'error') && (
        <button type="button" className="btn-primary" onClick={play}>
          {phase === 'error' ? '重试播放' : position === 0 ? '播放故事' : '播放问题和选项'}
        </button>
      )}
      {phase === 'playing' && <p role="status">正在播放，请听到结束。</p>}
      {phase === 'answer' && (
        <div>
          {keys.map((key, i) => (
            <button key={key} type="button" className="btn-secondary" onClick={() => answer(key)}>
              选项{['一', '二', '三'][i]}
            </button>
          ))}
          <button type="button" className="btn-secondary" onClick={() => answer(null)}>
            跳过这道题
          </button>
        </div>
      )}
      {phase === 'feedback' && (
        <>
          <p role="status">{feedback}</p>
          <button type="button" className="btn-primary" onClick={() => next(record)}>
            继续练习
          </button>
        </>
      )}
      <button type="button" className="btn-secondary" onClick={interrupt}>
        声音不清或被打断
      </button>
    </section>
  )
}
