import React, { useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../../core/runner.types'
import {
  CognitiveTaskIntro,
  CognitiveTaskTransition,
  CognitiveTaskCompletionNotice,
} from '../CognitiveTaskPresentation'
import './school-performance.css'
interface Props<T extends object> extends CognitiveTaskProps {
  kind: string
  material: string
  title: string
  intro: string
  example: string
  practiceTip: string
  itemOrder: (seed: string) => number[]
  renderRound: (item: number, practice: boolean, done: (r: T, valid: boolean) => void) => React.ReactNode
}
export function ObservedTask<T extends object>(p: Props<T>) {
  const [phase, to] = useState<
    'intro' | 'practice' | 'practiceResult' | 'ready' | 'formal' | 'save' | 'break' | 'done'
  >('intro')
  const [round, setRound] = useState(0),
    [pass, setPass] = useState(false),
    [block, setBlock] = useState(p.trialIndex)
  const [row, setRow] = useState<T | null>(null),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(false)
  const busy = useRef(false),
    appended = useRef(false),
    c = p.taskContext,
    n = Number(c.config.totalTrials)
  if (c.examinerAdministration !== 'TEACHER_OBSERVED_STUDENT')
    return <p role="alert">本任务须由学校分配到这名学生的主试操作。</p>
  if (
    c.testType !== p.kind ||
    c.engineVersion !== '1.0.0' ||
    c.scoringVersion !== '1.0.0' ||
    c.config.stimulusSetVersion !== p.material ||
    !c.randomSeed ||
    ![1, 2, 3].includes(n)
  )
    return <p role="alert">本次施测的冻结版本不符。</p>
  async function submit() {
    if (!row || busy.current) return
    busy.current = true
    setSaving(true)
    setError(false)
    try {
      if (!appended.current) {
        if ((await p.onTrialComplete(row as Record<string, unknown>)) === false) throw Error('save')
        appended.current = true
      }
      if (block + 1 === n) {
        await p.onTaskComplete?.()
        to('done')
      } else to('break')
    } catch {
      setError(true)
    } finally {
      busy.current = false
      setSaving(false)
    }
  }
  if (phase === 'intro')
    return (
      <CognitiveTaskIntro
        title={p.title}
        description={p.intro}
        example={<p>{p.example}</p>}
        hint={'主试先用独立示例演练，再完成 ' + n + ' 份正式材料。'}
        onAction={() => to('practice')}
      />
    )
  if (phase === 'practiceResult') {
    if (!pass && round === 2) return <p role="status">练习停在这里。请确认材料、操作与施测条件后重新安排。</p>
    return (
      <CognitiveTaskTransition
        title={pass ? '练习流程已完成' : '练习需要重做'}
        description={p.practiceTip}
        actionLabel={pass ? '准备正式测验' : '重新练习'}
        onAction={() => {
          setRound((v) => v + 1)
          to(pass ? 'ready' : 'practice')
        }}
      />
    )
  }
  if (phase === 'ready' || phase === 'break')
    return (
      <CognitiveTaskTransition
        title={phase === 'ready' ? '准备正式施测' : '本份记录已保存'}
        description="请在材料、学生和主试均就绪时继续。"
        actionLabel={phase === 'ready' ? '开始正式测验' : '下一份材料'}
        onAction={() => {
          if (phase === 'break') setBlock((v) => v + 1)
          setRow(null)
          appended.current = false
          setError(false)
          to('formal')
        }}
      />
    )
  if (phase === 'save')
    return (
      <section>
        <p role="status">{error ? '保存未确认，原记录已保留。' : '本份施测结束。'}</p>
        <button type="button" className="btn-primary" disabled={saving} onClick={() => void submit()}>
          {error ? '重试保存' : '保存本份记录'}
        </button>
      </section>
    )
  if (phase === 'done') return <CognitiveTaskCompletionNotice />
  const practice = phase === 'practice'
  return (
    <div key={practice ? 'practice' + round : 'formal' + block}>
      {p.renderRound(practice ? 0 : p.itemOrder(c.randomSeed)[block], practice, (r, valid) => {
        if (practice) {
          setPass(valid)
          to('practiceResult')
        } else {
          setRow(r)
          to('save')
        }
      })}
    </div>
  )
}
