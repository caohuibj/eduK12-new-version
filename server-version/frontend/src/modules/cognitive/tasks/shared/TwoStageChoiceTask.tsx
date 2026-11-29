import React, { useEffect, useRef, useState, type ReactNode } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import {
  captureFrameTimingOnset,
  resolveEventResponseTimestamp,
  type CognitiveTimingOnset,
} from '../../core/response-timing'
import { CognitiveFocusStage } from './CognitiveFocusStage'
import { CognitivePracticeReview } from './CognitivePracticeReview'
import { CognitiveTaskCompletionNotice, CognitiveTaskIntro, CognitiveTaskTransition } from './CognitiveTaskPresentation'
import './two-stage-choice.css'

export interface TwoStageObservation {
  cueOnMs: number
  cueOffMs: number
  targetOnMs: number
  targetOffMs: number
  choice: 0 | 1 | null
  input: 'keyboard' | 'pointer' | 'touch' | null
  rtMs: number | null
  premature: boolean
  interrupted: boolean
}
export interface TwoStageTiming {
  fixMs: number
  cueMs: number
  gapMs: number
  windowMs: number
}
export interface TwoStageTrialProps {
  timing: TwoStageTiming
  cue: ReactNode
  target: ReactNode
  labels: readonly [string, string]
  keyboardOnly: boolean
  onDone: (o: TwoStageObservation, startMs: number, extra?: Record<string, unknown>) => void
}
export function TwoStageTrial({ timing, cue, target, labels, keyboardOnly, onDone }: TwoStageTrialProps) {
  const board = useRef<HTMLDivElement>(null)
  const callback = useRef(onDone)
  callback.current = onDone
  const press = useRef<(choice: 0 | 1, input: NonNullable<TwoStageObservation['input']>, time: number) => void>(
    () => {},
  )
  const { fixMs, cueMs, gapMs, windowMs } = timing
  useEffect(() => {
    const root = board.current!
    let start = 0,
      frame = 0,
      timer = 0,
      active = true
    let onset: CognitiveTimingOnset | null = null
    let stage = 'fixation'
    const row: TwoStageObservation = {
      cueOnMs: 0,
      cueOffMs: 0,
      targetOnMs: 0,
      targetOffMs: 0,
      choice: null,
      input: null,
      rtMs: null,
      premature: false,
      interrupted: document.hidden,
    }
    function show(next: string) {
      stage = next
      root.dataset.sequenceStage = next
    }
    function at(deadline: number, action: (now: number) => void) {
      timer = window.setTimeout(
        () => {
          frame = window.requestAnimationFrame((now) => {
            if (active) action(now)
          })
        },
        Math.max(0, deadline - performance.now()),
      )
    }
    function finish(now: number) {
      if (!active || stage !== 'target') return
      if (row.rtMs !== null && now - start < row.targetOnMs + row.rtMs) {
        frame = window.requestAnimationFrame(finish)
        return
      }
      show('finished')
      row.targetOffMs = now - start
      callback.current(row, start)
    }
    function targetOn(now: number) {
      const result = captureFrameTimingOnset(now)
      if (result.ok) onset = result.onset
      else row.interrupted = true
      row.targetOnMs = now - start
      show('target')
      at(now + windowMs, finish)
    }
    function cueOff(now: number) {
      row.cueOffMs = now - start
      if (!gapMs) return targetOn(now)
      show('gap')
      at(now + gapMs, targetOn)
    }
    show('fixation')
    frame = window.requestAnimationFrame((now) => {
      if (!active) return
      start = now
      at(now + fixMs, (next) => {
        row.cueOnMs = next - start
        show('cue')
        at(next + cueMs, cueOff)
      })
    })
    press.current = (choice, input, time) => {
      if (!active || stage === 'finished' || row.choice !== null) return
      if (stage !== 'target') {
        row.premature = true
        return
      }
      if (!onset) {
        row.interrupted = true
        return
      }
      const measured = resolveEventResponseTimestamp(time, onset)
      if (!measured.ok) {
        row.interrupted = true
        return
      }
      if (measured.rtMs >= windowMs) return
      row.choice = choice
      row.rtMs = measured.rtMs
      row.input = input
      window.clearTimeout(timer)
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(finish)
    }
    const interrupt = () => {
      row.interrupted = true
    }
    const visibility = () => {
      if (document.hidden) interrupt()
    }
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.altKey || e.metaKey || e.ctrlKey || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return
      e.preventDefault()
      press.current(e.key === 'ArrowLeft' ? 0 : 1, 'keyboard', e.timeStamp)
    }
    window.addEventListener('keydown', key)
    window.addEventListener('blur', interrupt)
    window.addEventListener('resize', interrupt)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      active = false
      press.current = () => {}
      window.clearTimeout(timer)
      window.cancelAnimationFrame(frame)
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', interrupt)
      window.removeEventListener('resize', interrupt)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [fixMs, cueMs, gapMs, windowMs])
  return (
    <>
      <div className="two-stage-board" data-sequence-stage="fixation" ref={board}>
        <span data-stimulus="fixation">+</span>
        <span data-stimulus="cue">{cue}</span>
        <span data-stimulus="target">{target}</span>
      </div>
      <div className="two-stage-options">
        {labels.map((label, i) => (
          <button
            type="button"
            key={i}
            className="btn-secondary"
            aria-label={label}
            disabled={keyboardOnly}
            onPointerDown={(e) => {
              if (!e.isPrimary || e.button !== 0) return
              e.preventDefault()
              press.current(i === 0 ? 0 : 1, e.pointerType === 'touch' ? 'touch' : 'pointer', e.timeStamp)
            }}
          >
            <kbd>{i === 0 ? '←' : '→'}</kbd> {label}
          </button>
        ))}
      </div>
    </>
  )
}
interface Props<Q> extends CognitiveTaskProps {
  title: string
  description: ReactNode
  example: ReactNode
  hint: string
  formal: readonly Q[]
  practice: (round: number) => readonly Q[]
  timing: (q: Q, practice: boolean) => TwoStageTiming
  cue: (q: Q) => ReactNode
  target: (q: Q) => ReactNode
  labels: readonly [string, string]
  answer: (q: Q) => 0 | 1
  feedback: (q: Q) => string
  payload: (q: Q, o: TwoStageObservation, startMs: number, extra?: Record<string, unknown>) => Record<string, unknown>
  introReady?: boolean
  trialComponent?: React.ComponentType<TwoStageTrialProps>
  practiceCheck?: (extra?: Record<string, unknown>) => boolean
  breakEvery: number
}
export function TwoStageChoiceTask<Q>(p: Props<Q>) {
  const [mode, setMode] = useState<'intro' | 'practice' | 'review' | 'formal' | 'stopped'>('intro')
  const [round, setRound] = useState(0),
    [index, setIndex] = useState(0),
    [passed, setPassed] = useState(0)
  const [practiceCheckPassed, setPracticeCheckPassed] = useState(true)
  const [feedback, setFeedback] = useState<TwoStageObservation | null>(null)
  const [openedBlock, setOpenedBlock] = useState(0)
  const [status, setStatus] = useState<'idle' | 'saving' | 'error' | 'final-error' | 'done'>('idle')
  const pending = useRef<{ index: number; raw: Record<string, unknown> } | null>(null)
  const busy = useRef(false),
    accepted = useRef(-1)
  const formal = mode === 'formal',
    practice = p.practice(round)
  const total = p.formal.length
  const finish = async () => {
    setStatus('saving')
    try {
      await p.onTaskComplete?.()
      setStatus('done')
    } catch {
      setStatus('final-error')
    }
  }
  const save = async () => {
    const record = pending.current
    if (!record || busy.current) return
    busy.current = true
    setStatus('saving')
    try {
      if ((await p.onTrialComplete(record.raw)) === false) {
        setStatus('error')
        return
      }
      pending.current = null
      accepted.current = record.index
      if (record.index + 1 === total) await finish()
      else setStatus('idle')
    } catch {
      setStatus('error')
    } finally {
      busy.current = false
    }
  }
  if (mode === 'intro')
    return (
      <CognitiveTaskIntro
        title={p.title}
        disabled={p.introReady === false}
        description={p.description}
        example={p.example}
        hint={
          <>
            {p.hint} 可按左右方向键{p.taskContext.requiredInput === 'KEYBOARD' ? '。' : '，也可按屏幕按钮。'}
            请固定一种方式，保持本页可见。练习全对后开始正式测验，最多三轮。正式共{total}题。
          </>
        }
        onAction={() => {
          setIndex(0)
          setPassed(0)
          setMode('practice')
        }}
      />
    )
  if (mode === 'stopped')
    return (
      <section>
        <h2>本次停在练习阶段</h2>
        <p>请与组织者确认能看清图形和按键，并理解规则后再安排。</p>
      </section>
    )
  if (status === 'error')
    return (
      <CognitiveTaskTransition
        title="本题尚未保存"
        description="作答及时间已保留，请重新保存同一条记录。"
        actionLabel="重试保存"
        onAction={() => void save()}
      />
    )
  if (status === 'final-error')
    return (
      <CognitiveTaskTransition
        title="本次提交尚未确认"
        description="全部原始记录已保存。"
        actionLabel="重试提交"
        onAction={() => {
          if (!busy.current) {
            busy.current = true
            void finish().finally(() => {
              busy.current = false
            })
          }
        }}
      />
    )
  if (status === 'done' || (formal && p.trialIndex >= total && status !== 'saving'))
    return <CognitiveTaskCompletionNotice />
  if (status === 'saving' || (formal && p.trialIndex <= accepted.current)) return <p role="status">正在保存本题。</p>
  const block = Math.floor(p.trialIndex / p.breakEvery)
  if (formal && block > openedBlock)
    return (
      <CognitiveTaskTransition
        title="本组已完成"
        description={'已完成 ' + p.trialIndex + ' / ' + total + ' 题，可以休息。'}
        actionLabel="继续下一组"
        onAction={() => setOpenedBlock(block)}
      />
    )
  const q = formal ? p.formal[p.trialIndex] : practice[index]
  const correct = (o: TwoStageObservation) =>
    !o.interrupted && !o.premature && o.rtMs !== null && o.rtMs >= 150 && o.choice === p.answer(q)
  if (mode === 'review' && feedback) {
    const last = index + 1 === practice.length
    return (
      <CognitivePracticeReview
        completed={index + 1}
        total={practice.length}
        visual={
          <div className="two-stage-example">
            {p.cue(q)} → {p.target(q)}
          </div>
        }
        feedback={{
          correct: correct(feedback) && practiceCheckPassed,
          expected: p.labels[p.answer(q)],
          actual: feedback.choice === null ? '未及时作答' : p.labels[feedback.choice],
          explanation:
            (feedback.interrupted
              ? '中途切窗或计时中断。'
              : feedback.premature || (feedback.rtMs !== null && feedback.rtMs < 150)
                ? '请等目标出现，再作答。'
                : '') + p.feedback(q) + (!practiceCheckPassed ? ' 请在看到反馈前判断刚才的选择。' : ''),
        }}
        continueLabel={
          !last ? '继续练习' : passed === practice.length ? '开始正式测验' : round < 2 ? '重新练习' : '结束练习'
        }
        onContinue={() => {
          if (!last) {
            setIndex(index + 1)
            setMode('practice')
          } else if (passed === practice.length) setMode('formal')
          else if (round < 2) {
            setRound(round + 1)
            setMode('intro')
          } else setMode('stopped')
        }}
      />
    )
  }
  const Trial = p.trialComponent ?? TwoStageTrial
  return (
    <CognitiveFocusStage
      ariaLabel={p.title + (formal ? '正式测验' : '练习')}
      progress={{ completed: formal ? p.trialIndex : index, total: formal ? total : practice.length }}
    >
      <Trial
        key={mode + '/' + (formal ? p.trialIndex : index)}
        cue={p.cue(q)}
        target={p.target(q)}
        labels={p.labels}
        timing={p.timing(q, !formal)}
        keyboardOnly={p.taskContext.requiredInput === 'KEYBOARD'}
        onDone={(o, startMs, extra) => {
          if (!formal) {
            const checkPassed = p.practiceCheck?.(extra) ?? true
            setPracticeCheckPassed(checkPassed)
            if (correct(o) && checkPassed) setPassed((v) => v + 1)
            setFeedback(o)
            setMode('review')
            return
          }
          if (busy.current || pending.current || accepted.current === p.trialIndex) return
          pending.current = { index: p.trialIndex, raw: p.payload(q, o, startMs, extra) }
          void save()
        }}
      />
    </CognitiveFocusStage>
  )
}
