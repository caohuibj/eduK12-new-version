import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import {
  CognitiveTaskIntro,
  CognitiveTaskTransition,
  CognitiveTaskCompletionNotice,
} from './CognitiveTaskPresentation'
import { CognitiveFocusStage } from './CognitiveFocusStage'
import { atStep, stimulusOf, type Activity, type Prompt, type Recorded } from './block-activities/protocol'
import { ink } from './block-activities/object-drawings'
import './block-task.css'

type PictureComponent = React.ComponentType<{id:string}>
type ChoicesComponent = React.ComponentType<{ prompt: Prompt; options: NonNullable<Prompt['options']>; disabled: boolean; choose: (value: string) => void }>
function ActionPage({ prompt, onRecord, Choices, Picture }: { prompt: Prompt; onRecord: (event: Recorded) => void; Choices?: ChoicesComponent; Picture?: PictureComponent }) {
  const [typed, setTyped] = useState(''),
    [locked, setLocked] = useState(false)
  const callback = useRef(onRecord)
  callback.current = onRecord
  const select = useRef<(value: string) => void>(() => {})
  useLayoutEffect(() => {
    let live = true,
      shown = performance.now(),
      interrupted = document.hidden,
      timer = 0,
      choice = '',
      responded: number | null = null
    const finish = () => {
      if (!live) return
      live = false
      callback.current({
        id: prompt.id,
        stimulus: stimulusOf(prompt),
        value: choice,
        shown,
        responded,
        ended: performance.now(),
        interrupted,
      })
    }
    const frame = requestAnimationFrame(() => {
      shown = performance.now()
      if (prompt.duration) timer = window.setTimeout(finish, prompt.duration)
      select.current = (value) => {
        if (!live || responded !== null) return
        const now = performance.now()
        if (prompt.duration && now - shown > prompt.duration) return
        choice = value
        responded = now
        if (prompt.duration) setLocked(true)
        else finish()
      }
    })
    const lost = () => {
        interrupted = true
      },
      visibility = () => {
        if (document.hidden) lost()
      }
    window.addEventListener('blur', lost)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      live = false
      select.current = () => {}
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      window.removeEventListener('blur', lost)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [prompt])
  return (
    <section
      className="block-task"
      data-activity-step={prompt.id}
      aria-label="当前作业"
      onKeyDown={(e) => {
        if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault()
      }}
    >
      <h2>{prompt.title}</h2>
      {prompt.text && <p className="block-task__stimulus">{prompt.text}</p>}
      {prompt.picture && Picture && <Picture id={prompt.picture}/>}
      {prompt.picture && !Picture && (
        <svg className="block-task__image" role="img" aria-label="物品线图" viewBox="0 0 120 100">
          <g fill="none" stroke="currentColor" strokeWidth="2.1">
            {ink[prompt.picture].map((d, i) => (
              <path key={i} d={d} />
            ))}
          </g>
        </svg>
      )}
      {prompt.entry && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (typed.trim()) select.current(typed.trim())
          }}
        >
          <label>
            配对词
            <input autoComplete="off" maxLength={32} value={typed} onChange={(e) => setTyped(e.target.value)} />
          </label>
          <button type="submit" className="btn-primary" disabled={!typed.trim()}>
            提交配对词
          </button>
          <button type="button" className="btn-secondary" onClick={() => select.current('')}>
            想不起来
          </button>
        </form>
      )}
      {prompt.options && Choices && <Choices prompt={prompt} options={prompt.options} disabled={locked} choose={value=>select.current(value)}/>}
      {prompt.options && !Choices && (
        <div className="block-task__options">
          {prompt.options.map((o) => (
            <button
              type="button"
              key={o.value}
              className="btn-secondary"
              disabled={locked}
              onClick={() => select.current(o.value)}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
      {prompt.duration && (
        <p role="status">
          {locked
            ? '已选定，时段结束后继续。'
            : prompt.options
              ? '请在 ' + prompt.duration / 1000 + ' 秒内选择。'
              : '本页将在 ' + prompt.duration / 1000 + ' 秒后自动继续。'}
        </p>
      )}
    </section>
  )
}

interface Props<T> extends CognitiveTaskProps {
  Choices?: ChoicesComponent
  Picture?: PictureComponent
  kind: string
  material: string
  title: string
  instruction: string
  example: string
  practiceFeedback: (result: T) => string
  activity: Activity<T>
}
export function BlockTask<T>(p: Props<T>) {
  const { activity, taskContext: context } = p
  const n = Number(context.config.totalTrials)
  const [phase, phaseTo] = useState<'intro' | 'practice' | 'ready' | 'formal' | 'break' | 'stopped' | 'done'>(
    'intro',
  )
  const [round, setRound] = useState(0),
    [block, setBlock] = useState(p.trialIndex),
    [events, setEvents] = useState<Recorded[]>([])
  const [review, setReview] = useState<{ text: string; pass: boolean } | null>(null)
  const [saving, setSaving] = useState<'idle' | 'saving' | 'retry'>('idle')
  const busy = useRef(false),
    appended = useRef(false)
  const practice = phase === 'practice'
  const state = useMemo(
    () =>
      atStep(
        activity(
          practice ? context.randomSeed + '/practice/' + round : context.randomSeed,
          practice ? 0 : block,
          practice,
        ),
        phase === 'practice' || phase === 'formal' ? events : [],
      ),
    [activity, context.randomSeed, round, block, practice, phase, events],
  )
  if (
    context.testType !== p.kind ||
    context.engineVersion !== '1.0.0' ||
    context.scoringVersion !== '1.0.0' ||
    context.config.stimulusSetVersion !== p.material ||
    !context.randomSeed ||
    ![1, 2, 3].includes(n)
  )
    return <p role="alert">无法识别冻结的测验配置。</p>
  const reset = () => {
    setEvents([])
    setReview(null)
    setSaving('idle')
    appended.current = false
  }
  async function submit() {
    if (busy.current) return
    busy.current = true
    setSaving('saving')
    try {
      if (!appended.current) {
        if ((await p.onTrialComplete({ block, events })) === false) throw Error('save')
        appended.current = true
      }
      if (block + 1 === n) {
        await p.onTaskComplete?.()
        phaseTo('done')
      } else phaseTo('break')
      setSaving('idle')
    } catch {
      setSaving('retry')
    } finally {
      busy.current = false
    }
  }
  if (phase === 'intro' && block > 0)
    return (
      <CognitiveTaskTransition
        title="继续正式测验"
        description={'前 ' + block + ' 组已保存，准备好后继续第 ' + (block + 1) + ' 组。'}
        actionLabel="继续作答"
        onAction={() => phaseTo('formal')}
      />
    )
  if (phase === 'intro')
    return (
      <CognitiveTaskIntro
        title={p.title}
        description={p.instruction}
        example={<p>{p.example}</p>}
        hint={'先做独立练习，再完成 ' + n + ' 个正式区组。请保持页面可见。'}
        onAction={() => {
          reset()
          phaseTo('practice')
        }}
      />
    )
  if (phase === 'stopped') return <p role="status">本次停在练习。请与组织者核对规则后重新安排。</p>
  if (phase === 'done') return <CognitiveTaskCompletionNotice />
  if (phase === 'break')
    return (
      <CognitiveTaskTransition
        title="本组已保存"
        description="可稍作休息，再继续下一组。"
        actionLabel="开始下一组"
        onAction={() => {
          reset()
          setBlock((b) => b + 1)
          phaseTo('formal')
        }}
      />
    )
  if (phase === 'ready')
    return (
      <CognitiveTaskTransition
        title="练习已完成"
        description="正式阶段按相同规则作答。练习结果单独保留在当前页面。"
        actionLabel="开始正式测验"
        onAction={() => {
          reset()
          phaseTo('formal')
        }}
      />
    )
  if (review)
    return (
      <CognitiveTaskTransition
        title={review.pass ? '练习解析' : '再看一次规则'}
        description={review.text}
        actionLabel={review.pass ? '继续练习' : round < 2 ? '重新练习' : '结束练习'}
        onAction={() => {
          if (!review.pass) {
            if (round >= 2) {
              phaseTo('stopped')
              return
            }
            reset()
            setRound((x) => x + 1)
          } else setReview(null)
        }}
      />
    )
  if (state.done) {
    if (practice)
      return (
        <CognitiveTaskTransition
          title="练习流程结束"
          description={p.practiceFeedback(state.value)}
          actionLabel="查看练习结果"
          onAction={() => {
            setEvents([])
            phaseTo('ready')
          }}
        />
      )
    return (
      <div role="status">
        <p>{saving === 'retry' ? '本组提交尚未确认，原记录已保留。' : '本组作答已完成。'}</p>
        <button
          type="button"
          className="btn-primary"
          disabled={saving === 'saving'}
          onClick={() => void submit()}
        >
          {saving === 'retry' ? '重试保存' : saving === 'saving' ? '正在保存' : '保存本组'}
        </button>
      </div>
    )
  }
  const prompt = state.value
  return (
    <CognitiveFocusStage ariaLabel={p.title + (practice ? '练习' : '正式测验')}>
      <p>{practice ? '练习（第 ' + (round + 1) + ' 轮）' : '正式 · 第 ' + (block + 1) + ' / ' + n + ' 组'}</p>
      <ActionPage
        key={(practice ? 'p' + round : 'f' + block) + '/' + events.length}
        prompt={prompt}
        Choices={p.Choices}
        Picture={p.Picture}
        onRecord={(e) => {
          setEvents((items) => [...items, e])
          if (practice && (prompt.expected !== undefined || e.interrupted)) {
            const pass = !e.interrupted && e.value === prompt.expected
            setReview({
              pass,
              text: e.interrupted
                ? '练习中途离开了页面，请保持窗口可见。'
                : (pass ? '答对了。' : '请重试。') + (prompt.explain ?? ''),
            })
          }
        }}
      />
    </CognitiveFocusStage>
  )
}
