import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveFocusStage } from '../shared/CognitiveFocusStage'
import { CognitivePracticeReview } from '../shared/CognitivePracticeReview'
import { CognitiveTaskIntro, CognitiveTaskCompletionNotice, CognitiveTaskTransition } from '../shared/CognitiveTaskPresentation'
import { CountingBoard, CountScreen, RecallScreen } from './CountingScreens'
import { countingSpanPlan, countingSpanPractice, countTargets, maximumPracticeRounds } from './protocol'

type Answer = number | null
interface Observation { masks: number[]; countAnswers: Answer[]; recallAnswers: Answer[]; interrupted: boolean }
const list = (answers: Answer[]) => answers.map(a => a ?? '留空').join('、')

function CompleteSet({ masks, keyboardOnly, onDone }: { masks: number[]; keyboardOnly: boolean; onDone: (record: Observation) => void }) {
  const [counts, setCounts] = useState<Answer[]>([])
  const interrupted = useRef(document.hidden)
  useEffect(() => {
    const loseFocus = () => { interrupted.current = true }
    const onHidden = () => { if (document.hidden) loseFocus() }
    window.addEventListener('blur', loseFocus)
    document.addEventListener('visibilitychange', onHidden)
    return () => { window.removeEventListener('blur', loseFocus); document.removeEventListener('visibilitychange', onHidden) }
  }, [])
  return counts.length < masks.length
    ? <CountScreen key={counts.length} mask={masks[counts.length]} position={counts.length} length={masks.length}
        keyboardOnly={keyboardOnly} onDone={a => setCounts(previous => [...previous, a])} />
    : <RecallScreen length={masks.length} keyboardOnly={keyboardOnly} onDone={recallAnswers =>
        onDone({ masks: [...masks], countAnswers: [...counts], recallAnswers, interrupted: interrupted.current })} />
}

export function CountingSpanTask({ taskContext, trialIndex, onTrialComplete, onTaskComplete }: CognitiveTaskProps) {
  const total = Number(taskContext.config.totalTrials)
  const keyboardOnly = taskContext.requiredInput === 'KEYBOARD'
  const plan = useMemo(() => countingSpanPlan(taskContext.randomSeed, total), [taskContext.randomSeed, total])
  const [mode, setMode] = useState<'intro' | 'probe' | 'probe-review' | 'practice' | 'practice-review' | 'stopped' | 'formal'>('intro')
  const [round, setRound] = useState(0)
  const [probeIndex, setProbeIndex] = useState(0)
  const [probeAnswer, setProbeAnswer] = useState<Answer>(null)
  const [example, setExample] = useState<Observation | null>(null)
  const [startedSet, setStartedSet] = useState(0)
  const [previousInterrupted, setPreviousInterrupted] = useState(false)
  const [saving, setSaving] = useState<'idle' | 'pending' | 'error' | 'final-error' | 'finished'>('idle')
  const pending = useRef<{ index: number; data: Record<string, unknown> } | null>(null)
  const busy = useRef(false)
  const accepted = useRef(-1)
  const practice = useMemo(() => countingSpanPractice(taskContext.randomSeed, round), [taskContext.randomSeed, round])
  const repeat = () => {
    if (round + 1 >= maximumPracticeRounds) { setMode('stopped'); return }
    setRound(r => r + 1)
    setProbeIndex(0)
    setExample(null)
    setMode('intro')
  }
  const finish = async () => {
    setSaving('pending')
    try { await onTaskComplete?.(); setSaving('finished') }
    catch { setSaving('final-error') }
  }
  const save = async () => {
    if (busy.current || !pending.current) return
    const item = pending.current
    busy.current = true
    setSaving('pending')
    try {
      if (await onTrialComplete(item.data) === false) { setSaving('error'); return }
      accepted.current = item.index
      pending.current = null
      if (item.index + 1 === total) await finish()
      else setSaving('idle')
    } catch { setSaving('error') }
    finally { busy.current = false }
  }
  if (mode === 'intro') return <CognitiveTaskIntro title="儿童计数广度"
    description="先数蓝色圆形，灰色方块跳过。每屏报一个数，同时把它记住。一组结束，按第一屏、第二屏的顺序填回这些数。"
    example={<div className="countingspan-example"><CountingBoard mask={73} /><p>这一屏有3个圆，选3再确认。假如下一屏有5个圆，整组结束就依次填3、5。</p></div>}
    hint={<>{keyboardOnly ? '用数字键2至7作答，Tab和回车可操作屏幕按钮。' : '点屏幕数字或用键盘2至7作答。'}
      先练点数两屏，再练一组完整回忆。正式共{total}组，每组2至4屏，组间可休息。一组中请留在本页，换窗口会让这一组无法计分。没有倒计时，确认本屏后不能翻看。请独立完成，也请把纸笔收好。看不清图形时请告诉组织者。</>}
    onAction={() => setMode('probe')} />
  if (mode === 'stopped') return <section className="countingspan-screen" aria-label="练习结束"><h2>本次停在练习阶段</h2>
    <p>请和组织者一起再试试辨认圆形、一个一个点数，以及按屏幕出现的顺序填数。</p></section>
  if (mode === 'probe') return <CognitiveFocusStage ariaLabel="单屏点数练习">
    <CountScreen key={round + '-' + probeIndex} mask={practice.counting[probeIndex]} position={probeIndex} length={2}
      keyboardOnly={keyboardOnly} onDone={answer => { setProbeAnswer(answer); setMode('probe-review') }} />
  </CognitiveFocusStage>
  if (mode === 'probe-review') {
    const mask = practice.counting[probeIndex]
    const correct = probeAnswer === countTargets(mask)
    return <CognitivePracticeReview completed={probeIndex + 1} total={2} visual={<CountingBoard mask={mask} />}
      feedback={{ correct, expected: String(countTargets(mask)), actual: String(probeAnswer ?? '没数清'),
        explanation: '从上往下、从左往右看，每个蓝圆数一次，灰方块跳过。这一屏共有' + countTargets(mask) + '个圆。' }}
      continueLabel={correct ? probeIndex === 0 ? '继续练习' : '开始顺序练习' : round + 1 < maximumPracticeRounds ? '重看规则' : '结束练习'}
      onContinue={() => {
        if (!correct) repeat()
        else if (probeIndex === 0) { setProbeIndex(1); setMode('probe') }
        else setMode('practice')
      }} />
  }
  if (mode === 'practice') return <CognitiveFocusStage ariaLabel="完整计数广度练习">
    <CompleteSet masks={practice.integrated} keyboardOnly={keyboardOnly} onDone={record => { setExample(record); setMode('practice-review') }} />
  </CognitiveFocusStage>
  if (mode === 'practice-review' && example) {
    const truth = example.masks.map(countTargets)
    const countOK = truth.every((v, i) => v === example.countAnswers[i])
    const recallOK = truth.every((v, i) => v === example.recallAnswers[i])
    const correct = countOK && recallOK && !example.interrupted
    return <CognitivePracticeReview completed={1} total={1}
      feedback={{ correct, expected: list(truth), actual: '每屏点数 ' + list(example.countAnswers) + '，按序回忆 ' + list(example.recallAnswers),
        explanation: example.interrupted ? '练习中窗口失去焦点。请保持页面可见，再练一次。'
          : !countOK ? '先把每屏圆形点清，确认前检查数字，再记住它排第几。'
          : !recallOK ? '你点对了圆。回忆时第一格放第一屏的数量，第二格放第二屏的数量。'
          : '点数和回忆顺序都正确。正式题会有2至4屏，组内不再给答案。' }}
      continueLabel={correct ? '开始正式测验' : round + 1 < maximumPracticeRounds ? '重看规则' : '结束练习'}
      onContinue={() => { if (correct) setMode('formal'); else repeat() }} />
  }
  if (saving === 'error') return <CognitiveTaskTransition title="本组尚未保存" description="原始作答已保留，请保持页面打开后重新保存。"
    actionLabel="重试保存" onAction={() => { void save() }} />
  if (saving === 'final-error') return <CognitiveTaskTransition title="本次提交尚未确认" description="正式记录已保存，请重新提交测验。"
    actionLabel="重试提交" onAction={() => {
      if (busy.current) return
      busy.current = true
      void finish().finally(() => { busy.current = false })
    }} />
  if (saving === 'finished' || trialIndex >= total && saving !== 'pending') return <CognitiveTaskCompletionNotice />
  if (saving === 'pending' || trialIndex <= accepted.current) return <p role="status">正在保存本组作答。</p>
  if (trialIndex > startedSet) return <CognitiveTaskTransition title="本组已完成"
    description={'已完成 ' + trialIndex + ' / ' + total + ' 组。' + (previousInterrupted ? '刚才一组出现切屏或失焦，这组已从计分中排除。' : '') + '休息片刻，准备好再开始。'} actionLabel="开始下一组"
    onAction={() => setStartedSet(trialIndex)} />
  return <CognitiveFocusStage ariaLabel="儿童计数广度正式作答" progress={{ completed: trialIndex, total, label: '已完成组数' }}>
    <CompleteSet key={trialIndex} masks={plan[trialIndex].masks} keyboardOnly={keyboardOnly} onDone={record => {
      setPreviousInterrupted(record.interrupted)
      pending.current = { index: trialIndex, data: { ...record } }
      void save()
    }} />
  </CognitiveFocusStage>
}
