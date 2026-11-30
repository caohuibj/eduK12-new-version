import React, { useMemo, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveFocusStage } from '../shared/CognitiveFocusStage'
import { CognitivePracticeReview, type PracticeReview } from '../shared/CognitivePracticeReview'
import { CognitivePracticeResult, CognitiveTaskIntro, CognitiveTaskCompletionNotice, CognitiveTaskTransition } from '../shared/CognitiveTaskPresentation'
import { AntTrial, arrows, directionName, type Observation } from './AntTrial'
import { formalPlan, practicePlan, practiceCount, practiceMinimum, maximumPracticeRounds, blockLength } from './protocol'

function CueExamples() {
  return <div className="ant-cue-examples" aria-label="四种提示">
    {[
      { label: '无提示', top: '', center: '+', bottom: '' },
      { label: '中央提示', top: '', center: '✳', bottom: '' },
      { label: '双提示', top: '✳', center: '+', bottom: '✳' },
      { label: '位置提示', top: '✳', center: '+', bottom: '' },
    ].map(c => <figure key={c.label}><div aria-hidden="true"><span>{c.top}</span><span>{c.center}</span><span>{c.bottom}</span></div><figcaption>{c.label}</figcaption></figure>)}
  </div>
}

export function AntTask({ taskContext, trialIndex, onTrialComplete, onTaskComplete }: CognitiveTaskProps) {
  const total = Number(taskContext.config.totalTrials)
  const keyboardOnly = taskContext.requiredInput === 'KEYBOARD'
  const formal = useMemo(() => formalPlan(taskContext.randomSeed, total), [taskContext.randomSeed, total])
  const [phase, setPhase] = useState<'intro' | 'practice' | 'result' | 'formal'>('intro')
  const [round, setRound] = useState(0)
  const [index, setIndex] = useState(0)
  const [correct, setCorrect] = useState(0)
  const [feedback, setFeedback] = useState<PracticeReview | null>(null)
  const [releasedBlock, setReleasedBlock] = useState(0)
  const [saveFailure, setSaveFailure] = useState<{ index: number; payload: Record<string, unknown> } | null>(null)
  const [finalFailure, setFinalFailure] = useState(false)
  const lastAccepted = useRef(-1)
  const retrying = useRef(false)
  const finalize = async () => {
    try {
      await onTaskComplete?.()
      setFinalFailure(false)
    } catch {
      setFinalFailure(true)
    }
  }
  const save = async (at: number, payload: Record<string, unknown>) => {
    let accepted = false
    try {
      accepted = await onTrialComplete(payload) !== false
    } catch {
      // The host has not confirmed the record. Retain its original frame and input times.
    }
    if (!accepted) {
      setSaveFailure(previous => previous && previous.index > at ? previous : { index: at, payload })
      return
    }
    lastAccepted.current = Math.max(lastAccepted.current, at)
    setSaveFailure(previous => previous?.index === at ? null : previous)
    if (at + 1 === total) await finalize()
  }
  const retry = async (action: () => Promise<void>) => {
    if (retrying.current) return
    retrying.current = true
    try { await action() } finally { retrying.current = false }
  }
  const practice = useMemo(() => practicePlan(taskContext.randomSeed, round), [taskContext.randomSeed, round])
  const startPractice = () => {
    setIndex(0)
    setCorrect(0)
    setFeedback(null)
    setPhase('practice')
  }
  if (phase === 'intro') return <CognitiveTaskIntro title="注意网络测验（箭头版）"
    description={<>先看中央十字。箭头可能出现在十字上方或下方。只看那一行正中央箭头，朝左就选左，朝右就选右。保持准确，看到目标后尽快作答。</>}
    hint={<>{keyboardOnly ? '请用键盘 ← 和 → 键作答。' : '可用键盘 ← → 或下方的左右按钮。请全程保持同一种输入方式。'}
      练习共8题，至少答对7题才能开始。正式共{total}题{total === 288 ? '，每96题可休息一次' : ''}。练习时有较长时间；正式时箭头出现后约1.7秒内要作答，错过会进入下一题。看到星号时先别按。如看不清中央箭头，请先告诉组织者。</>}
    example={<div className="ant-example" aria-label="提示和目标示例">
      <CueExamples />
      <p>上方或下方出现一颗星，箭头就会在那一行出现。中央一颗星、上下两颗星只表示快要出现。有时没有星。</p>
      <strong aria-label="两侧朝右，中央朝左">→ → ← → →</strong><small>中央朝左，选「左」。周围箭头可以朝另一个方向。</small>
      <strong aria-label="单个朝右箭头">→</strong><small>单个箭头朝右，选「右」。行的位置和应选的方向是两回事。</small>
    </div>} onAction={startPractice} />
  if (phase === 'result') {
    const passed = correct >= practiceMinimum
    if (!passed && round + 1 >= maximumPracticeRounds) return <section className="p-6 text-center" aria-label="练习结束">
      <h2>本次停在练习阶段</h2><p>第三轮答对 {correct} / {practiceCount} 题。请与组织者一起确认箭头方向、视力和输入设置后，再另行尝试。</p>
    </section>
    return <CognitivePracticeResult correct={correct} total={practiceCount} passed={passed}
      onContinue={() => setPhase('formal')} onRetry={() => { setRound(r => r + 1); setPhase('intro') }}
      detail={passed ? '正式阶段没有逐题反馈。保持注视，星号出现后等待目标行。' : '请回看规则。位置线索只说明去哪一行找，按键方向由中间箭头决定。'} />
  }
  if (phase === 'practice' && feedback) return <CognitivePracticeReview completed={index + 1} total={practiceCount}
    feedback={feedback} visual={<strong aria-label="刚才的目标行" className="text-3xl">{arrows(practice[index])}</strong>}
    onContinue={() => {
      setFeedback(null)
      if (index + 1 === practiceCount) setPhase('result')
      else setIndex(i => i + 1)
    }} />
  if (saveFailure && trialIndex === saveFailure.index) return <CognitiveTaskTransition
    title="这题的记录尚未保存" description="本次选择和用时已保留。请保持页面打开，重新保存同一条记录。"
    actionLabel="重试保存" onAction={() => { void retry(() => save(saveFailure.index, saveFailure.payload)) }} />
  if (finalFailure) return <CognitiveTaskTransition title="测验提交尚未确认"
    description="正式记录已保存。请保持页面打开，重新提交本次测验。" actionLabel="重试提交"
    onAction={() => { void retry(finalize) }} />
  if (phase === 'formal' && trialIndex < total && trialIndex <= lastAccepted.current) return <p role="status">已保存，正在进入下一题。</p>
  if (phase === 'formal' && trialIndex >= total) return <CognitiveTaskCompletionNotice />
  const block = Math.floor(trialIndex / blockLength(total))
  if (phase === 'formal' && block > releasedBlock) return <CognitiveTaskTransition
    title="本组已完成" description={<>已完成 {trialIndex} / {total} 题。可以松开双手、休息一会儿。准备好后开始下一组。</>}
    actionLabel="继续下一组" onAction={() => setReleasedBlock(block)} />
  const isPractice = phase === 'practice'
  const stimulus = isPractice ? practice[index] : formal[trialIndex]
  const finish = async (t: Observation) => {
    if (isPractice) {
      const rt = t.answer ? t.answer.atMs - t.targetOnMs : null
      const premature = t.premature || (rt !== null && rt < 150)
      const hit = !premature && !t.interrupted && t.answer?.direction === t.direction
      if (hit) setCorrect(value => value + 1)
      setFeedback({ correct: hit, expected: directionName(t.direction),
        actual: t.answer ? directionName(t.answer.direction) : '未在窗口内作答',
        explanation: t.interrupted ? '此题发生窗口或计时中断。请保持测验窗口可见。'
          : premature ? '请等目标出现再按键，不要在星号阶段抢答。'
          : '目标在' + (t.location === 'top' ? '上' : '下') + '方。中央箭头朝' + directionName(t.direction) + '，所以选' + directionName(t.direction) + '。' })
      return
    }
    await save(trialIndex, { ...t })
  }
  return <CognitiveFocusStage ariaLabel={isPractice ? '注意网络练习' : '注意网络正式作答'}
    progress={{ completed: isPractice ? index : trialIndex, total: isPractice ? practiceCount : total }}>
    <AntTrial key={phase + '-' + (isPractice ? index : trialIndex)} stimulus={stimulus} practice={isPractice}
      keyboardOnly={keyboardOnly} onFinish={t => { void finish(t) }} />
  </CognitiveFocusStage>
}
