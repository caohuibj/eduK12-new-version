import React, { useEffect, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { BlockTask } from '../shared/BlockTask'
import type { Option, Prompt } from '../shared/block-activities/protocol'
import { activity, material } from './protocol'
function Options({
  prompt,
  options,
  disabled,
  choose,
}: {
  prompt: Prompt
  options: Option[]
  disabled: boolean
  choose: (s: string) => void
}) {
  const ref = useRef<HTMLAudioElement>(null),
    started = useRef(false),
    sent = useRef(false)
  const [view, setView] = useState<'idle' | 'playing' | 'failed'>('idle')
  useEffect(() => {
    const el = ref.current
    return () => {
      el?.pause()
    }
  }, [])
  if (!prompt.clip)
    return (
      <div className="block-task__options">
        {options.map((o) => (
          <button
            type="button"
            className="btn-secondary"
            key={o.value}
            disabled={disabled}
            onClick={() => choose(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    )
  const id = prompt.clip.id
  function finish(value: string) {
    if (sent.current) return
    sent.current = true
    ref.current?.pause()
    choose(value)
  }
  function error() {
    if (sent.current) return
    if ((ref.current?.currentTime ?? 0) > 0) {
      finish('unheard')
      return
    }
    started.current = false
    setView('failed')
  }
  function play() {
    if (!ref.current || started.current || sent.current) return
    started.current = true
    setView('playing')
    void ref.current.play().catch(error)
  }
  return (
    <div>
      <audio
        ref={ref}
        preload="auto"
        src={new URL(`./audio/${id}.mp3`, import.meta.url).href}
        onEnded={() => {
          if (started.current) finish('heard')
        }}
        onError={error}
      />
      <button type="button" className="btn-primary" disabled={disabled || view === 'playing'} onClick={play}>
        {view === 'failed' ? '重试播放' : view === 'playing' ? '正在播放' : '播放语音'}
      </button>
      <button type="button" className="btn-secondary" disabled={disabled} onClick={() => finish('unheard')}>
        声音不清或未播完
      </button>
    </div>
  )
}
export function Task(p: CognitiveTaskProps) {
  return (
    <BlockTask
      {...p}
      kind="voiceemotion"
      title="普通话声音情绪辨认"
      instruction="听一段合成的普通话，选它听起来最像的语气。句子的内容是中性的。每段正式音只播一次。"
      example="同一句「桌上放着一本书」，说话的起伏和节奏不同，听起来的语气也会不同。"
      material={material}
      activity={activity}
      Choices={Options}
      practiceFeedback={(rows) =>
        '已练习四种设计语气。其中 ' + rows.filter((r) => r.target === r.response).length + ' 次与示范标签一致。'
      }
    />
  )
}
