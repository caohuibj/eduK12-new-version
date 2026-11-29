import { useMemo, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveFocusStage } from '../shared/CognitiveFocusStage'
import { CognitivePracticeReview } from '../shared/CognitivePracticeReview'
import {
  CognitiveTaskIntro,
  CognitiveTaskCompletionNotice,
  CognitiveTaskTransition,
} from '../shared/CognitiveTaskPresentation'
import { CardFace, CardScreen, Probe, Retention, type IntervalRecord, type Observation } from './Screens'
import { baselineCount, plan, type Action, type Badge, type Shape } from './protocol'

type Mode = 'intro' | 'practice' | 'feedback' | 'cards' | 'encode' | 'retention' | 'stopped'
export function EventProspectiveTask({
  taskContext,
  trialIndex,
  onTrialComplete,
  onTaskComplete,
}: CognitiveTaskProps) {
  const total = Number(taskContext.config.totalTrials)
  const { target, cards } = useMemo(
    () => plan(taskContext.randomSeed, total),
    [taskContext.randomSeed, total],
  )
  const [mode, setMode] = useState<Mode>('intro'),
    [special, setSpecial] = useState(false)
  const [practice, setPractice] = useState(0),
    [failures, setFailures] = useState(0),
    [answer, setAnswer] = useState<Action | null>(null)
  const [saving, setSaving] = useState<'idle' | 'pending' | 'error' | 'final-error' | 'finished'>('idle')
  const inFlight = useRef(false),
    accepted = useRef(-1),
    pending = useRef<{ index: number; payload: Record<string, unknown> } | null>(null)
  const interval = useRef<IntervalRecord | null>(null)
  const keyboardOnly = taskContext.requiredInput === 'KEYBOARD'
  const cut = baselineCount(total)
  const practiceShape: Shape = practice === 0 ? '圆形' : '方形'
  const practiceBadge: Badge = special && practice === 1 ? target : target === '小花' ? '月牙' : '小花'
  const expected = special && practice === 1 ? '特别键' : practiceShape
  async function finish() {
    setSaving('pending')
    try {
      await onTaskComplete?.()
      setSaving('finished')
    } catch {
      setSaving('final-error')
    }
  }
  async function save() {
    if (inFlight.current || !pending.current) return
    inFlight.current = true
    setSaving('pending')
    const { index, payload } = pending.current
    try {
      if ((await onTrialComplete(payload)) === false) {
        setSaving('error')
        return
      }
      pending.current = null
      accepted.current = index
      if (index === total - 1) await finish()
      else {
        if (index + 1 === cut) {
          setFailures(0)
          setPractice(0)
          setSpecial(true)
          setMode('encode')
        }
        setSaving('idle')
      }
    } catch {
      setSaving('error')
    } finally {
      inFlight.current = false
    }
  }
  function record(payload: Record<string, unknown>) {
    if (inFlight.current || pending.current || accepted.current === trialIndex) return
    pending.current = { index: trialIndex, payload }
    void save()
  }
  function rehearse(row: Observation) {
    setAnswer(row.action)
    setMode('feedback')
  }
  if (saving === 'error')
    return (
      <CognitiveTaskTransition
        title="本张尚未保存"
        description="保留了刚才的原始作答，请重新保存。"
        actionLabel="重试保存"
        onAction={() => {
          void save()
        }}
      />
    )
  if (saving === 'final-error')
    return (
      <CognitiveTaskTransition
        title="提交尚未确认"
        description="全部作答均已保存，请重新提交。"
        actionLabel="重试提交"
        onAction={() => {
          if (!inFlight.current) {
            inFlight.current = true
            void finish().finally(() => {
              inFlight.current = false
            })
          }
        }}
      />
    )
  if (saving === 'finished') return <CognitiveTaskCompletionNotice />
  if (saving === 'pending' || trialIndex <= accepted.current) return <p role="status">正在保存作答。</p>
  if (mode === 'intro')
    return (
      <CognitiveTaskIntro
        title="事件线索前瞻记忆"
        description="给卡片左边的大图形分类。圆形选圆形，方形选方形。卡片右边还有一个小徽记。"
        example={
          <>
            <CardFace shape="圆形" badge="太阳" />
            <p>左边是圆，所以选圆形。</p>
          </>
        }
        hint={
          <>
            先练两张，再做{cut}
            张卡。随后会学一个新规则，做四道单双数题，继续分卡并在最后回顾规则。请独立完成，把纸笔收好。按规则准确作答，熟悉后自然加快。F
            代表圆形，J 代表方形。切换窗口会中断当前卡片。
          </>
        }
        onAction={() => setMode('practice')}
      />
    )
  if (mode === 'stopped')
    return (
      <div className="prospective-panel">
        <h2>本次停在练习阶段</h2>
        <p>请和组织者一起检查图形、徽记与按键的对应关系，再安排一次测验。</p>
      </div>
    )
  if (mode === 'encode')
    return (
      <CognitiveTaskTransition
        title="记住稍后要做的事"
        description={
          '接下来，遇到「' +
          target +
          '」徽记就选特别键（空格），不用按形状。遇到其他徽记继续按形状分类。先练两张。'
        }
        actionLabel="练习新规则"
        onAction={() => setMode('practice')}
      />
    )
  if (mode === 'practice')
    return (
      <CognitiveFocusStage ariaLabel="卡片分类练习">
        <CardScreen
          key={practice}
          shape={practiceShape}
          badge={practiceBadge}
          special={special}
          keyboardOnly={keyboardOnly}
          onDone={rehearse}
        />
      </CognitiveFocusStage>
    )
  if (mode === 'feedback') {
    const correct = answer === expected
    return (
      <CognitivePracticeReview
        completed={practice + 1}
        total={2}
        visual={<CardFace shape={practiceShape} badge={practiceBadge} />}
        feedback={{
          correct,
          expected,
          actual: answer ?? '未作答',
          explanation:
            special && practiceBadge === target
              ? '遇到约定徽记，选特别键。'
              : '看左边的大图形，这张应选' + expected + '。',
        }}
        continueLabel={
          correct
            ? practice === 0
              ? '下一张练习'
              : special
                ? '开始单双数小游戏'
                : '开始正式分类'
            : failures >= 2
              ? '结束练习'
              : '重看规则'
        }
        onContinue={() => {
          if (!correct) {
            setFailures(failures + 1)
            setPractice(0)
            setMode(failures >= 2 ? 'stopped' : special ? 'encode' : 'intro')
          } else if (practice === 0) {
            setPractice(1)
            setMode('practice')
          } else setMode(special ? 'retention' : 'cards')
        }}
      />
    )
  }
  if (mode === 'retention')
    return (
      <CognitiveFocusStage ariaLabel="间隔活动">
        <Retention
          onDone={(row) => {
            interval.current = row
            setMode('cards')
          }}
        />
      </CognitiveFocusStage>
    )
  return (
    <CognitiveFocusStage ariaLabel="事件线索前瞻记忆正式作答" progress={{ completed: trialIndex, total }}>
      {trialIndex === cards.length ? (
        <Probe onDone={record} />
      ) : cards[trialIndex] ? (
        <CardScreen
          key={trialIndex}
          shape={cards[trialIndex].shape}
          badge={cards[trialIndex].badge}
          special={cards[trialIndex].period === 'intention'}
          keyboardOnly={keyboardOnly}
          onDone={(row) =>
            record({
              kind: 'card',
              id: cards[trialIndex].id,
              ...row,
              retention: trialIndex === cut ? interval.current : null,
            })
          }
        />
      ) : (
        <p role="status">正在提交回顾。</p>
      )}
    </CognitiveFocusStage>
  )
}
