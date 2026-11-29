import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import {
  TwoStageChoiceTask,
  TwoStageTrial,
  type TwoStageTrialProps,
  type TwoStageObservation,
} from './TwoStageChoiceTask'
import {
  arrows,
  blockSize,
  materialVersion,
  practice,
  ratingWindow,
  schedule,
  timing,
  trialCounts,
  type MonitoringTask,
} from './error-monitoring-protocol'

const judgments = [
  ['error', '我觉得选错了'],
  ['correct', '我觉得选对了'],
  ['unsure', '我还不能确定'],
] as const
type Judgment = (typeof judgments)[number][0]
interface FirstResponse {
  row: TwoStageObservation
  startMs: number
}

function AwarenessTrial(props: TwoStageTrialProps) {
  const [first, setFirst] = useState<FirstResponse | null>(null)
  const choose = useRef<(choice: Judgment) => void>(() => {})
  const done = useRef(props.onDone)
  done.current = props.onDone
  useLayoutEffect(() => {
    if (!first) return
    let timer = 0,
      active = true,
      interrupted = document.hidden,
      startMs: number | null = null
    const finish = (choice: Judgment | null) => {
      if (!active || startMs === null) return
      active = false
      const stopMs = performance.now()
      const observed = stopMs - startMs <= ratingWindow ? choice : null
      done.current(first.row, first.startMs, { rating: { choice: observed, startMs, stopMs, interrupted } })
    }
    const frame = requestAnimationFrame(() => {
      startMs = performance.now()
      timer = window.setTimeout(() => finish(null), ratingWindow)
    })
    choose.current = finish
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      const answer = judgments[Number(e.key) - 1]
      if (answer && ['1', '2', '3'].includes(e.key)) {
        e.preventDefault()
        finish(answer[0])
      }
    }
    const interrupt = () => {
      interrupted = true
    }
    const hidden = () => {
      if (document.hidden) interrupt()
    }
    window.addEventListener('blur', interrupt)
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('keydown', key)
    return () => {
      active = false
      choose.current = () => {}
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      window.removeEventListener('blur', interrupt)
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('keydown', key)
    }
  }, [first])
  if (!first)
    return (
      <TwoStageTrial
        {...props}
        onDone={(row, startMs) => {
          if (row.choice === null) {
            props.onDone(row, startMs, { rating: null })
            return
          }
          setFirst({ row, startMs })
        }}
      />
    )
  return (
    <section aria-label="反馈前判断">
      <h2>刚才中间箭头的方向，你选对了吗？</h2>
      <p>请在 4 秒内选择。可以按数字键 1、2、3。</p>
      <div className="two-stage-options">
        {judgments.map(([value, label], i) => (
          <button
            key={value}
            disabled={props.keyboardOnly}
            type="button"
            className="btn-secondary"
            onClick={() => choose.current(value)}
          >
            <kbd>{i + 1}</kbd> {label}
          </button>
        ))}
      </div>
    </section>
  )
}
export function ErrorMonitoringTask({ kind, ...props }: CognitiveTaskProps & { kind: MonitoringTask }) {
  const c = props.taskContext,
    total = Number(c.config.totalTrials),
    awareness = kind === 'errorawareness'
  const [exampleAnswer, setExampleAnswer] = useState<Judgment | null>(null)
  const formal = useMemo(
    () =>
      c.testType === kind &&
      c.engineVersion === '1.0.0' &&
      c.scoringVersion === '1.0.0' &&
      c.config.stimulusSetVersion === materialVersion(kind) &&
      c.randomSeed &&
      trialCounts.some((n) => n === total)
        ? schedule(kind, c.randomSeed, total)
        : [],
    [c, kind, total],
  )
  if (!formal.length) return <p role="alert">无法识别本次冻结材料，请联系组织者。</p>
  return (
    <TwoStageChoiceTask
      {...props}
      key={c.sessionId + '/' + c.attemptNo}
      title={awareness ? '反馈前错误觉察' : '错误后的行为调整'}
      description={
        awareness
          ? '先判断中间箭头朝哪边，再判断自己刚才是否选错。正式环节不会提示对错。'
          : '只判断一排箭头正中间的方向。即使上一题按错，也请继续看下一排。正式环节连续进行。'
      }
      example={
        awareness ? (
          <section aria-label="错误判断示例">
            <p className="two-stage-example">→ → ← → →</p>
            <p>这排箭头的中央向左。假设你刚才按了右键，而且已经发现它按错了。现在怎么记录？</p>
            {judgments.map(([value, label]) => (
              <button
                type="button"
                key={value}
                className="btn-secondary"
                onClick={() => setExampleAnswer(value)}
              >
                {label}
              </button>
            ))}
            {exampleAnswer && (
              <p role="status">
                {exampleAnswer === 'error'
                  ? '示例完成。实际作答时，请按自己的判断报告。'
                  : '示例里已经发现按错，请选择对应的记录。'}
              </p>
            )}
          </section>
        ) : (
          <p className="two-stage-example">→ → ← → → 中间向左，选「向左」。</p>
        )
      }
      introReady={!awareness || exampleAnswer === 'error'}
      hint={
        '正式箭头最多出现 0.9 秒，练习为 2.5 秒。两侧箭头有时指向另一边。' +
        (awareness ? '作答后有 4 秒判断，可以如实选「我还不能确定」。' : '每 32 题可休息。')
      }
      formal={formal}
      practice={(round) => practice(kind, c.randomSeed, round)}
      timing={(_, training) => timing(training)}
      cue={() => '+'}
      target={(q) => <span aria-label="方向箭头">{arrows(q)}</span>}
      labels={['向左', '向右']}
      answer={(q) => q.center}
      feedback={(q) =>
        '中间箭头向' +
        (q.center ? '右。' : '左。') +
        (awareness ? '回想自己的选择，再标记是否选错。' : '忽略两侧的箭头。')
      }
      trialComponent={awareness ? AwarenessTrial : TwoStageTrial}
      practiceCheck={
        awareness
          ? (extra) => {
              const response = extra?.rating as { choice: Judgment | null; interrupted: boolean } | null
              return !!response && response.choice !== null && !response.interrupted
            }
          : undefined
      }
      payload={(q, o, startMs, extra) => ({ ...q, ...o, startMs, ...extra })}
      breakEvery={blockSize}
    />
  )
}
