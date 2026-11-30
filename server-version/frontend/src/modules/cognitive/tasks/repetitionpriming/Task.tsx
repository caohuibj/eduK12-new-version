import { useMemo, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveFocusStage } from '../shared/CognitiveFocusStage'
import {
  CognitiveTaskCompletionNotice,
  CognitiveTaskIntro,
  CognitiveTaskTransition,
} from '../shared/CognitiveTaskPresentation'
import { schedule, practiceStudy, practiceTest, practiceOptions } from './protocol'
import { Interlude, StudyItem, Recognize, type StudyRecord, type TestRecord } from './Items'
import { Picture } from './Picture'
import './style.css'

type Mode = 'intro' | 'practice-study' | 'practice-test' | 'feedback' | 'stopped' | 'formal'
export function Task({ taskContext, trialIndex, onTrialComplete, onTaskComplete }: CognitiveTaskProps) {
  const total = Number(taskContext.config.totalTrials)
  const rows = useMemo(() => schedule(taskContext.randomSeed, total), [taskContext.randomSeed, total])
  const keyboardOnly = taskContext.requiredInput === 'KEYBOARD'
  const [mode, setMode] = useState<Mode>('intro'),
    [attempt, setAttempt] = useState(1)
  const [studyOk, setStudyOk] = useState(false),
    [testOk, setTestOk] = useState(false),
    [bridged, setBridged] = useState(false)
  const [saving, setSaving] = useState<'idle' | 'pending' | 'error' | 'final-error' | 'done'>('idle')
  const pending = useRef<StudyRecord | TestRecord | null>(null),
    saved = useRef(-1),
    busy = useRef(false)
  const finalize = async () => {
    try {
      await onTaskComplete?.()
      setSaving('done')
    } catch {
      setSaving('final-error')
    }
  }
  const save = async () => {
    if (!pending.current || busy.current) return
    busy.current = true
    setSaving('pending')
    try {
      if ((await onTrialComplete({ ...pending.current })) === false) {
        setSaving('error')
        return
      }
      saved.current = trialIndex
      pending.current = null
      if (trialIndex === total - 1) await finalize()
      else setSaving('idle')
    } catch {
      setSaving('error')
    } finally {
      busy.current = false
    }
  }
  const accept = (r: StudyRecord | TestRecord) => {
    pending.current = r
    void save()
  }
  if (mode === 'intro')
    return (
      <CognitiveTaskIntro
        title="知觉重复启动"
        description={
          <p>先看完整图，想想自己平时怎样使用这个物品。接着做两道点数小题，再看断开的线条，选出物品名称。</p>
        }
        example={
          <div className="rp-example">
            <Picture object="fish" whole />
            <span>完整线图会在短暂呈现后消失。请一直看着屏幕。</span>
          </div>
        }
        hint={
          <>
            先练习看一张图和认一张图。正式有{total / 3}张完整图和{(total / 3) * 2}
            张碎片图。能看见图但认不出时请选择「看过图，认不出」。键盘可以用 Tab
            移到选项，回车选取。请留在本页。
          </>
        }
        onAction={() => setMode('practice-study')}
      />
    )
  if (mode === 'stopped')
    return (
      <section className="rp-card">
        <h2>本次停在练习阶段</h2>
        <p>请和组织者一起确认能看清图、读懂四个名称和完成用法判断。</p>
      </section>
    )
  if (mode === 'feedback') {
    const passed = studyOk && testOk
    return (
      <CognitiveTaskTransition
        title={passed ? '练习完成' : '再看一次练习示例'}
        description={
          <div className="rp-example">
            <Picture object="pencil" whole />
            <span>
              {studyOk ? '已经完成完整图的判断。' : '要看到整张图并完成一次用法判断。'}
              这支铅笔有尖头、长杆和末端的短套。从断开的线索选「铅笔」。
            </span>
          </div>
        }
        actionLabel={passed ? '开始正式测验' : attempt < 3 ? '重新练习' : '结束练习'}
        onAction={() => {
          if (passed) setMode('formal')
          else if (attempt < 3) {
            setAttempt((a) => a + 1)
            setMode('practice-study')
          } else setMode('stopped')
        }}
      />
    )
  }
  if (saving === 'error')
    return (
      <CognitiveTaskTransition
        title="本题尚未保存"
        description="作答已保留。重试会保存相同记录。"
        actionLabel="重试保存"
        onAction={() => void save()}
      />
    )
  if (saving === 'final-error')
    return (
      <CognitiveTaskTransition
        title="提交尚未确认"
        description="所有正式记录已保存。"
        actionLabel="重试提交"
        onAction={() => {
          if (!busy.current) {
            busy.current = true
            setSaving('pending')
            void finalize().finally(() => {
              busy.current = false
            })
          }
        }}
      />
    )
  if (saving === 'done' || (trialIndex >= total && saving !== 'pending'))
    return <CognitiveTaskCompletionNotice />
  if (saving === 'pending' || trialIndex <= saved.current) return <p role="status">正在保存本题作答。</p>
  const practice = mode !== 'formal',
    q = rows[trialIndex]
  const content =
    mode === 'practice-study' ? (
      <StudyItem
        key={'ps' + attempt}
        item={practiceStudy}
        keyboardOnly={keyboardOnly}
        onDone={(r) => {
          setStudyOk(!r.interrupted && r.judgment !== null)
          setMode('practice-test')
        }}
      />
    ) : mode === 'practice-test' ? (
      <Recognize
        key={'pt' + attempt}
        item={practiceTest}
        options={practiceOptions}
        keyboardOnly={keyboardOnly}
        onDone={(r) => {
          setTestOk(r.choice === practiceOptions.indexOf(practiceTest.name))
          setMode('feedback')
        }}
      />
    ) : trialIndex === total / 3 && !bridged ? (
      <Interlude onDone={() => setBridged(true)} keyboardOnly={keyboardOnly} />
    ) : q.stage === 'study' ? (
      <StudyItem key={trialIndex} item={q.item} onDone={accept} keyboardOnly={keyboardOnly} />
    ) : (
      <Recognize
        key={trialIndex}
        item={q.item}
        options={q.options}
        onDone={accept}
        keyboardOnly={keyboardOnly}
      />
    )
  return (
    <CognitiveFocusStage
      ariaLabel={practice ? '物品图片练习' : '物品图片正式作答'}
      progress={{
        completed: practice ? (mode === 'practice-study' ? 0 : 1) : trialIndex,
        total: practice ? 2 : total,
      }}
    >
      <section className="rp-card">{content}</section>
    </CognitiveFocusStage>
  )
}
