import { useMemo, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveFocusStage } from '../shared/CognitiveFocusStage'
import { CognitivePracticeReview } from '../shared/CognitivePracticeReview'
import {
  CognitiveTaskCompletionNotice,
  CognitiveTaskIntro,
  CognitiveTaskTransition,
} from '../shared/CognitiveTaskPresentation'
import { NamingItem } from './NamingItem'
import { Stimulus } from './Stimulus'
import { formalItems, matchesName, practice, type NamingMode, type Response } from './protocol'
import './style.css'

type Phase = 'intro' | 'entry' | 'practice' | 'review' | 'stopped' | 'formal'
type Saving = 'idle' | 'pending' | 'error' | 'final-error' | 'done'
export function Task({ taskContext, trialIndex, onTrialComplete, onTaskComplete }: CognitiveTaskProps) {
  const total = Number(taskContext.config.totalTrials)
  const items = useMemo(() => formalItems(taskContext.randomSeed, total), [taskContext.randomSeed, total])
  const [phase, setPhase] = useState<Phase>('intro'),
    [entryMode, setMode] = useState<NamingMode>('self')
  const [index, setIndex] = useState(0),
    [round, setRound] = useState(0),
    [passed, setPassed] = useState(0)
  const [feedback, setFeedback] = useState<{ correct: boolean; actual: string } | null>(null)
  const [baselineReady, setBaselineReady] = useState(false),
    [saving, setSaving] = useState<Saving>('idle')
  const pending = useRef<{ index: number; row: Response } | null>(null),
    busy = useRef(false),
    confirmed = useRef(-1)
  async function finalize() {
    setSaving('pending')
    try {
      await onTaskComplete?.()
      setSaving('done')
    } catch {
      setSaving('final-error')
    }
  }
  async function save() {
    const record = pending.current
    if (!record || busy.current) return
    busy.current = true
    setSaving('pending')
    try {
      if ((await onTrialComplete({ ...record.row })) === false) {
        setSaving('error')
        return
      }
      confirmed.current = record.index
      pending.current = null
      if (record.index + 1 === total) await finalize()
      else setSaving('idle')
    } catch {
      setSaving('error')
    } finally {
      busy.current = false
    }
  }
  const begin = (m: NamingMode) => {
    setMode(m)
    setPassed(0)
    setIndex(0)
    setPhase('practice')
  }
  if (phase === 'intro')
    return (
      <CognitiveTaskIntro
        title="不完整物体辨认"
        description="看一张图，想到是什么物体，就输入它的中文名称。还没想好时，可以再看多一些线条。最后有另一组完整的新图。"
        example={
          <figure className="fragment-example">
            <div>
              {[1, 3, 4].map((level) => (
                <Stimulus key={level} id="demo" level={level} />
              ))}
            </div>
            <figcaption>例如，看到菇盖和菇柄时，就可以输入「蘑菇」。</figcaption>
          </figure>
        }
        hint={
          '没有倒计时。每一级可报一次名称，正式题不提示答案。本次有 ' +
          total +
          ' 张正式图。请留在本页；切换窗口会中断当前图。'
        }
        onAction={() => setPhase('entry')}
      />
    )
  if (phase === 'entry')
    return (
      <section className="fragment-card">
        <h2>谁来输入名称？</h2>
        <p>可以自己输入。需要帮助时，请先说出名称，由身边的人照原话输入。照录者请勿提示、换词或纠正。</p>
        <div className="fragment-actions">
          <button className="btn-primary" onClick={() => begin('self')}>
            我自己输入
          </button>
          <button className="btn-secondary" onClick={() => begin('verbatim')}>
            我说，别人照录
          </button>
        </div>
      </section>
    )
  if (phase === 'stopped')
    return (
      <section className="fragment-card">
        <h2>本次停在练习阶段</h2>
        <p>请和组织者一起确认是否能看清图形、理解规则并输入中文名称。</p>
      </section>
    )
  if (phase === 'review' && feedback) {
    const last = index + 1 === practice.length,
      ready = passed === practice.length
    return (
      <CognitivePracticeReview
        completed={index + 1}
        total={practice.length}
        visual={
          <div className="fragment-example">
            <Stimulus id={practice[index].id} level={4} />
          </div>
        }
        feedback={{
          ...feedback,
          expected: index === 0 ? '冰淇淋' : '气球',
          explanation:
            index === 0
              ? '上面是冰淇淋球，下面有尖尖的蛋筒。认出时就输入名称；还没认出可以再看一些。'
              : '图里有鼓起的球身，下面系着细绳。这一张一开始就是完整图，只报一次名称。',
        }}
        continueLabel={!last ? '继续练习' : ready ? '开始正式测验' : round < 2 ? '重新练习' : '结束练习'}
        onContinue={() => {
          if (!last) {
            setIndex(index + 1)
            setPhase('practice')
          } else if (ready) setPhase('formal')
          else if (round < 2) {
            setRound(round + 1)
            setPhase('intro')
          } else setPhase('stopped')
        }}
      />
    )
  }
  if (saving === 'error')
    return (
      <CognitiveTaskTransition
        title="本图尚未保存"
        description="本图命名记录已保留。"
        actionLabel="重试保存"
        onAction={() => void save()}
      />
    )
  if (saving === 'final-error')
    return (
      <CognitiveTaskTransition
        title="本次提交尚未确认"
        description="图像记录已经保存，可以重新提交。"
        actionLabel="重试提交"
        onAction={() => {
          if (!busy.current) {
            busy.current = true
            void finalize().finally(() => {
              busy.current = false
            })
          }
        }}
      />
    )
  if (saving === 'done' || (trialIndex >= total && saving !== 'pending'))
    return <CognitiveTaskCompletionNotice />
  if (saving === 'pending' || trialIndex <= confirmed.current) return <p role="status">正在保存本图。</p>
  const training = phase === 'practice',
    item = training ? practice[index] : items[trialIndex]
  if (!training && item.condition === 'whole' && !baselineReady)
    return (
      <CognitiveTaskTransition
        title="接下来直接看完整图"
        description="下面是刚才没有出现过的物体。每张图只报一次名字；实在想不出可以选择完整图也没认出。"
        actionLabel="开始整图命名"
        onAction={() => setBaselineReady(true)}
      />
    )
  return (
    <CognitiveFocusStage
      ariaLabel={training ? '物体命名练习' : '正式物体命名'}
      progress={{ completed: training ? index : trialIndex, total: training ? practice.length : total }}
    >
      <NamingItem
        key={phase + ':' + (training ? index : trialIndex)}
        item={item}
        training={training}
        keyboardOnly={taskContext.requiredInput === 'KEYBOARD'}
        onAnswer={(result) => {
          if (training) {
            const last = result.attempts[result.attempts.length - 1] ?? null,
              correct = result.status === 'completed' && matchesName(item.id, last)
            if (correct) setPassed((p) => p + 1)
            setFeedback({
              correct,
              actual:
                result.status === 'interrupted'
                  ? '观察中断'
                  : result.status === 'skipped'
                    ? '跳过本图'
                    : (last ?? '完整图也没认出'),
            })
            setPhase('review')
          } else {
            pending.current = {
              index: trialIndex,
              row: { itemId: item.id, condition: item.condition, entryMode, ...result },
            }
            void save()
          }
        }}
      />
    </CognitiveFocusStage>
  )
}
