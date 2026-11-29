import React, { useEffect, useRef, useState, type ReactNode } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveFocusStage } from './CognitiveFocusStage'
import { CognitivePracticeReview } from './CognitivePracticeReview'
import { CognitiveTaskIntro, CognitiveTaskTransition, CognitiveTaskCompletionNotice } from './CognitiveTaskPresentation'
import { playScheduledPair, type SoundPlayback, type TonePair } from './scheduled-tone-pair'

import './tone-pair.css'

export interface PairObservation {
  answerIndex: 0 | 1 | null
  playback: SoundPlayback
  response: 'choice' | 'unsure' | 'inaudible' | 'none'
  interrupted: boolean
}
interface PairItem extends TonePair {
  itemId: string
}
interface Props<Q extends PairItem> extends CognitiveTaskProps {
  title: string
  rule: string
  example: ReactNode
  hint: string
  prompt: string
  labels: readonly [string, string]
  formal: readonly Q[]
  practice: (round: number) => readonly Q[]
  correct: (q: Q) => 0 | 1
  explain: (q: Q) => string
  blockSize: number
}
function PairQuestion({
  q,
  prompt,
  labels,
  onDone,
  keyboardOnly,
}: {
  q: TonePair
  prompt: string
  labels: readonly [string, string]
  onDone: (value: PairObservation) => void
  keyboardOnly: boolean
}) {
  const [state, setState] = useState<'ready' | 'playing' | SoundPlayback>('ready')
  const active = useRef<AbortController | undefined>(undefined)
  const status = useRef(state)
  const submitted = useRef(false)
  const disturbed = useRef(false)
  const set = (v: typeof state) => {
    status.current = v
    setState(v)
  }
  useEffect(() => {
    const interrupt = () => {
      if (status.current === 'playing') {
        disturbed.current = true
        active.current?.abort()
      }
      if (status.current === 'completed') {
        disturbed.current = true
        setState('interrupted')
      }
    }
    const hidden = () => {
      if (document.hidden) interrupt()
    }
    window.addEventListener('blur', interrupt)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('blur', interrupt)
      document.removeEventListener('visibilitychange', hidden)
      const controller = active.current
      active.current = undefined
      controller?.abort()
    }
  }, [])
  const play = async () => {
    if (status.current !== 'ready') return
    const controller = new AbortController()
    active.current = controller
    set('playing')
    if (document.hidden) {
      disturbed.current = true
      controller.abort()
    }
    const outcome = await playScheduledPair(q, controller.signal)
    if (active.current === controller) {
      if (outcome === 'interrupted') disturbed.current = true
      set(outcome)
    }
  }
  const submit = (answerIndex: 0 | 1 | null, response: PairObservation['response']) => {
    if (submitted.current || state === 'ready' || state === 'playing') return
    submitted.current = true
    const playback = status.current as SoundPlayback
    const available = playback === 'completed' && !disturbed.current
    onDone({
      playback,
      interrupted: disturbed.current,
      answerIndex: available ? answerIndex : null,
      response: available ? response : 'none',
    })
  }
  const allowed = (e: React.MouseEvent) => !keyboardOnly || e.detail === 0
  return (
    <section className="tone-pair-panel" aria-label="听音作答">
      <h2>{prompt}</h2>
      {state === 'ready' && (
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            void play()
          }}
        >
          播放本题
        </button>
      )}
      {state === 'playing' && <p role="status">正在呈现两个声音，请先听完。</p>}
      {state === 'completed' && (
        <>
          <p>两声已播放完毕，请选择。</p>
          <div className="tone-pair-options">
            {labels.map((label, i) => (
              <button
                type="button"
                key={label}
                className="btn-primary"
                onClick={(e) => {
                  if (allowed(e)) submit(i as 0 | 1, 'choice')
                }}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              className="btn-secondary"
              onClick={(e) => {
                if (allowed(e)) submit(null, 'unsure')
              }}
            >
              听到了，分不清
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={(e) => {
                if (allowed(e)) submit(null, 'inaudible')
              }}
            >
              声音没听清
            </button>
          </div>
        </>
      )}
      {(state === 'interrupted' || state === 'unavailable') && (
        <>
          <p role="alert">
            {state === 'interrupted' ? '本题期间发生中断，本题无法计分。' : '设备未能完成播放，本题无法计分。'}
          </p>
          <button type="button" className="btn-secondary" onClick={() => submit(null, 'none')}>
            记录本题并继续
          </button>
        </>
      )}
    </section>
  )
}

function SoundCheck({ onPass }: { onPass: () => void }) {
  const [ready, setReady] = useState(false)
  const [state, setState] = useState<'ready' | 'playing' | SoundPlayback>('ready')
  const [trouble, setTrouble] = useState(false)
  const active = useRef<AbortController | undefined>(undefined)
  useEffect(() => {
    const blur = () => {
      active.current?.abort()
      setState('ready')
    }
    const hidden = () => {
      if (document.hidden) blur()
    }
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', hidden)
      const c = active.current
      active.current = undefined
      c?.abort()
    }
  }, [])
  const play = async () => {
    if (!ready || active.current) return
    const c = new AbortController()
    active.current = c
    setState('playing')
    setTrouble(false)
    const result = await playScheduledPair({ firstHz: 480, secondHz: 640, toneMs: 350, gapMs: 350 }, c.signal)
    if (active.current === c) {
      active.current = undefined
      setState(result)
    }
  }
  return (
    <section className="tone-pair-panel">
      <h2>开始前，先确认能听清</h2>
      <p>找安静的地方，戴好双耳耳机。先把音量调到舒适程度，正式开始后保持不变。感到不适可以停止。</p>
      <label>
        <input
          type="checkbox"
          checked={ready}
          disabled={state === 'playing'}
          onChange={(e) => {
            setReady(e.target.checked)
            setState('ready')
          }}
        />{' '}
        我已戴好耳机，周围安静，音量舒适
      </label>
      <button
        type="button"
        className="btn-secondary"
        disabled={!ready || state === 'playing'}
        onClick={() => {
          void play()
        }}
      >
        {state === 'playing' ? '正在试听' : '播放试听'}
      </button>
      {ready && state === 'completed' && (
        <div className="tone-pair-options">
          <button className="btn-primary" onClick={onPass}>
            两声都听清了，开始练习
          </button>
          <button
            className="btn-secondary"
            onClick={() => {
              setTrouble(true)
              setState('ready')
            }}
          >
            试听没听清
          </button>
        </div>
      )}
      {(trouble || state === 'unavailable' || state === 'interrupted') && (
        <p role="alert">请检查耳机和播放设备后重新试听。仍听不清或不舒服，请停止并联系组织者。</p>
      )}
    </section>
  )
}

export function TonePairTask<Q extends PairItem>(p: Props<Q>) {
  const [mode, setMode] = useState<'intro' | 'check' | 'practice' | 'feedback' | 'formal' | 'stopped'>('intro')
  const [round, setRound] = useState(0),
    [index, setIndex] = useState(0),
    [correct, setCorrect] = useState(0)
  const [obs, setObs] = useState<PairObservation | null>(null),
    [block, setBlock] = useState(0)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'error' | 'final-error' | 'done'>('idle')
  const pending = useRef<{ index: number; payload: Record<string, unknown> } | undefined>(undefined),
    busy = useRef(false),
    accepted = useRef(-1)
  const training = p.practice(round),
    total = p.formal.length
  const final = async () => {
    setSaveState('saving')
    try {
      await p.onTaskComplete?.()
      setSaveState('done')
    } catch {
      setSaveState('final-error')
    }
  }
  const save = async () => {
    if (busy.current || !pending.current) return
    const item = pending.current
    busy.current = true
    setSaveState('saving')
    try {
      if ((await p.onTrialComplete(item.payload)) === false) {
        setSaveState('error')
        return
      }
      pending.current = undefined
      accepted.current = item.index
      if (item.index + 1 === total) await final()
      else setSaveState('idle')
    } catch {
      setSaveState('error')
    } finally {
      busy.current = false
    }
  }
  if (mode === 'intro')
    return (
      <CognitiveTaskIntro
        title={p.title}
        description={p.rule}
        example={p.example}
        actionLabel="检查设备"
        hint={
          <>
            {p.hint} 正式共{total}
            题，每题只播放一次。先听完两声再选，没有作答倒计时。切换窗口会使当前听音题不计分。练习需4题全对，最多三轮。
            {p.taskContext.requiredInput === 'KEYBOARD' ? '请用 Tab 选择按钮、回车确认。' : ''}
          </>
        }
        onAction={() => setMode('check')}
      />
    )
  if (mode === 'check')
    return (
      <SoundCheck
        onPass={() => {
          setIndex(0)
          setCorrect(0)
          setMode('practice')
        }}
      />
    )
  if (mode === 'stopped')
    return (
      <section className="tone-pair-panel">
        <h2>本次停在练习阶段</h2>
        <p>请和组织者检查能否听清两声以及是否理解作答规则，再决定是否另行参加。</p>
      </section>
    )
  if (mode === 'feedback' && obs) {
    const q = training[index],
      hit = obs.answerIndex === p.correct(q) && !obs.interrupted && obs.playback === 'completed'
    const last = index + 1 === training.length,
      passed = correct === training.length
    return (
      <CognitivePracticeReview
        completed={index + 1}
        total={training.length}
        feedback={{
          correct: hit,
          expected: p.labels[p.correct(q)],
          actual:
            obs.answerIndex !== null
              ? p.labels[obs.answerIndex]
              : obs.response === 'inaudible'
                ? '没听清声音'
                : obs.response === 'unsure'
                  ? '听到了但分不清'
                  : '未完成呈现',
          explanation:
            obs.interrupted || obs.playback !== 'completed'
              ? '本题未获得可计分的完整作答。请保持耳机与窗口稳定。'
              : p.explain(q),
        }}
        continueLabel={!last ? '继续练习' : passed ? '开始正式测验' : round < 2 ? '重听规则和试听' : '结束练习'}
        onContinue={() => {
          if (!last) {
            setIndex(index + 1)
            setMode('practice')
          } else if (passed) setMode('formal')
          else if (round < 2) {
            setRound(round + 1)
            setMode('intro')
          } else setMode('stopped')
        }}
      />
    )
  }
  if (saveState === 'error')
    return (
      <CognitiveTaskTransition
        title="本题尚未保存"
        description="本题的原始记录已保留。"
        actionLabel="重试保存"
        onAction={() => {
          void save()
        }}
      />
    )
  if (saveState === 'final-error')
    return (
      <CognitiveTaskTransition
        title="本次提交尚未确认"
        description="正式记录已保存。"
        actionLabel="重试提交"
        onAction={() => {
          if (!busy.current) {
            busy.current = true
            void final().finally(() => {
              busy.current = false
            })
          }
        }}
      />
    )
  if (saveState === 'done' || (p.trialIndex >= total && saveState !== 'saving'))
    return <CognitiveTaskCompletionNotice />
  if (saveState === 'saving' || p.trialIndex <= accepted.current) return <p role="status">正在保存本题记录。</p>
  const currentBlock = Math.floor(p.trialIndex / p.blockSize)
  if (mode === 'formal' && currentBlock > block)
    return (
      <CognitiveTaskTransition
        title="本组已完成"
        description={'已完成 ' + p.trialIndex + ' / ' + total + ' 题。可在下一题播放前休息。'}
        actionLabel="开始下一组"
        onAction={() => setBlock(currentBlock)}
      />
    )
  const practice = mode === 'practice',
    q = practice ? training[index] : p.formal[p.trialIndex]
  return (
    <CognitiveFocusStage
      ariaLabel={p.title + (practice ? '练习' : '正式作答')}
      progress={{ completed: practice ? index : p.trialIndex, total: practice ? training.length : total }}
    >
      <PairQuestion
        key={mode + '/' + (practice ? index : p.trialIndex)}
        q={q}
        prompt={p.prompt}
        labels={p.labels}
        keyboardOnly={p.taskContext.requiredInput === 'KEYBOARD'}
        onDone={(value) => {
          if (practice) {
            if (value.playback === 'completed' && !value.interrupted && value.answerIndex === p.correct(q))
              setCorrect((n) => n + 1)
            setObs(value)
            setMode('feedback')
          } else {
            pending.current = { index: p.trialIndex, payload: { itemId: q.itemId, ...value } }
            void save()
          }
        }}
      />
    </CognitiveFocusStage>
  )
}
