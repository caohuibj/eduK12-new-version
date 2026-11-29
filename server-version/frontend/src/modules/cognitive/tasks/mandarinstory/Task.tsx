import React, { useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import {
  CognitiveTaskIntro,
  CognitiveTaskTransition,
  CognitiveTaskCompletionNotice,
} from '../shared/CognitiveTaskPresentation'
import { CognitiveFocusStage } from '../shared/CognitiveFocusStage'
import { audioUrl, formFor, material } from './protocol'
import { StoryRound, type OralRecord } from './StoryRound'

export function Task({ taskContext: ctx, trialIndex, onTrialComplete, onTaskComplete }: CognitiveTaskProps) {
  const [phase, setPhase] = useState<
    'intro' | 'sound' | 'practice' | 'review' | 'ready' | 'formal' | 'save' | 'break' | 'done'
  >('intro')
  const [block, setBlock] = useState(trialIndex),
    [round, setRound] = useState(0)
  const [record, setRecord] = useState<OralRecord | null>(null),
    [heard, setHeard] = useState(false)
  const [pending, setPending] = useState(false),
    [error, setError] = useState(false)
  const busy = useRef(false),
    appended = useRef(false)
  if (
    ctx.testType !== 'mandarinstory' ||
    ctx.engineVersion !== '1.0.0' ||
    ctx.scoringVersion !== '1.0.0' ||
    ctx.config.stimulusSetVersion !== material ||
    ctx.config.totalTrials !== 2 ||
    !ctx.randomSeed
  )
    return <p role="alert">故事版本与冻结配置不符。</p>
  async function save() {
    if (busy.current || !record) return
    busy.current = true
    setPending(true)
    setError(false)
    try {
      if (!appended.current) {
        if ((await onTrialComplete({ ...record })) === false) throw Error('save')
        appended.current = true
      }
      if (block === 1) {
        await onTaskComplete?.()
        setPhase('done')
      } else setPhase('break')
    } catch {
      setError(true)
    } finally {
      busy.current = false
      setPending(false)
    }
  }
  if (phase === 'intro')
    return (
      <CognitiveTaskIntro
        title="普通话口头故事理解"
        description="先听一个小故事，再听三个问题。每题听完三个选项后选一个，也可以跳过。"
        example={<p>例如，问题问谁拿走了球，请选刚才故事里拿球的人。</p>}
        hint="正式阶段听两篇故事，每段只播一次。请在安静的地方调好音量。"
        onAction={() => setPhase('sound')}
      />
    )
  if (phase === 'sound')
    return (
      <section>
        <h2>确认音量</h2>
        <audio controls src={audioUrl('soundcheck')} onEnded={() => setHeard(true)} />
        <p>播完后，确认能听清这句话再开始。可以调整音量后重听。</p>
        <button type="button" className="btn-primary" disabled={!heard} onClick={() => setPhase('practice')}>
          听清了，进入练习
        </button>
      </section>
    )
  if (phase === 'review') {
    const passed = record?.delivery === 'complete' && record.answers.some((a) => a.choice !== null)
    if (!passed && round === 2) return <p role="status">本次停在练习。请与组织者确认声音和规则后重新安排。</p>
    return (
      <>
        <CognitiveTaskTransition
          title={passed ? '练习完成' : '再练一次'}
          description={
            passed ? '已经完成试听、选择和反馈。' : '先听完整问题和三个选项，然后选出与故事相符的一项。'
          }
          actionLabel={passed ? '准备正式测验' : '重听练习'}
          onAction={() => {
            setRecord(null)
            setRound((n) => n + 1)
            setPhase(passed ? 'ready' : 'practice')
          }}
        />
        {passed && round < 2 && (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setRecord(null)
              setRound((n) => n + 1)
              setPhase('practice')
            }}
          >
            再听一次练习
          </button>
        )}
      </>
    )
  }
  if (phase === 'ready' || phase === 'break')
    return (
      <CognitiveTaskTransition
        title={phase === 'ready' ? '正式测验' : '第一篇已保存'}
        description={
          '准备听第 ' + (phase === 'ready' ? block + 1 : 2) + ' 篇。听到声音不清或被打断，请直接标记。'
        }
        actionLabel={phase === 'ready' ? '开始正式测验' : '开始第二篇'}
        onAction={() => {
          if (phase === 'break') setBlock(1)
          setError(false)
          appended.current = false
          setRecord(null)
          setPhase('formal')
        }}
      />
    )
  if (phase === 'save')
    return (
      <section>
        <p role="status">
          {error
            ? '保存未确认，作答记录已保留。'
            : record?.delivery === 'interrupted'
              ? '本篇已记录播放中断。'
              : '本篇作答完毕。'}
        </p>
        <button type="button" className="btn-primary" disabled={pending} onClick={() => void save()}>
          {error ? '重试保存' : '保存本篇'}
        </button>
      </section>
    )
  if (phase === 'done') return <CognitiveTaskCompletionNotice />
  const practice = phase === 'practice'
  const id = practice ? 'P' : formFor(ctx.randomSeed) + (block + 1)
  return (
    <CognitiveFocusStage ariaLabel={practice ? '故事练习' : '故事理解'}>
      <StoryRound
        key={id + '/' + round}
        id={id}
        onDone={(r) => {
          setRecord(r)
          setPhase(practice ? 'review' : 'save')
        }}
      />
    </CognitiveFocusStage>
  )
}
