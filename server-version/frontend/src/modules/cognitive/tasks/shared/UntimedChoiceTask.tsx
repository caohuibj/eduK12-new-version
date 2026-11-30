import React, { useEffect, useRef, useState, type ReactNode } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveFocusStage } from './CognitiveFocusStage'
import { CognitivePracticeReview } from './CognitivePracticeReview'
import { CognitiveTaskCompletionNotice, CognitiveTaskIntro, CognitiveTaskTransition } from './CognitiveTaskPresentation'
import './untimed-choice.css'

type Answer = number | null
export interface UntimedChoiceObservation {
  responseMs: number | null
  input: 'keyboard' | 'pointer' | 'touch' | 'assistive' | null
}
const absent: UntimedChoiceObservation = { responseMs: null, input: null }
interface Choice { label: string; visual?: ReactNode }
interface Props<Q> extends CognitiveTaskProps {
  title: string; description: ReactNode; example: ReactNode; hint: string
  eligible?: { question: string; confirm: string; decline: string; stop: string }
  formal: readonly Q[]; practice: (round: number) => readonly Q[]
  prompt: (q: Q) => ReactNode; options: (q: Q) => readonly Choice[]; answer: (q: Q) => number
  explanation: (q: Q) => string; payload: (q: Q, answerIndex: Answer, interrupted: boolean, observation: UntimedChoiceObservation) => Record<string, unknown>
  breakEvery?: number
}
function Question({ prompt, options, keyboardOnly, onConfirm }: { prompt: ReactNode; options: readonly Choice[]
  keyboardOnly: boolean; onConfirm: (answer: Answer, interrupted: boolean, observation: UntimedChoiceObservation) => void }) {
  const [selected, setSelected] = useState<Answer | undefined>()
  const interrupted = useRef(document.hidden)
  const onset = useRef<number | null>(null)
  const observation = useRef<UntimedChoiceObservation>(absent)
  const activation = useRef<UntimedChoiceObservation['input']>(null)
  const choose = (value: Answer, input: UntimedChoiceObservation['input']) => {
    const now = performance.now()
    const elapsed = onset.current === null ? null : now - onset.current
    observation.current = value === null ? absent : {
      responseMs: elapsed !== null && Number.isFinite(elapsed) && elapsed >= 0 ? Math.round(elapsed) : null, input,
    }
    setSelected(value)
  }
  useEffect(() => {
    const frame = window.requestAnimationFrame(at => { onset.current = at })
    return () => window.cancelAnimationFrame(frame)
  }, [])
  const finished = useRef(false)
  const confirm = () => {
    if (selected === undefined || finished.current) return
    finished.current = true
    onConfirm(selected, interrupted.current, interrupted.current ? absent : observation.current)
  }
  useEffect(() => {
    const mark = () => { interrupted.current = true }
    const hidden = () => { if (document.hidden) mark() }
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return
      const index = 'abcd'.indexOf(e.key.toLowerCase())
      if (e.key.length === 1 && index >= 0 && index < options.length) { e.preventDefault(); choose(index, 'keyboard') }
    }
    window.addEventListener('keydown', key)
    window.addEventListener('blur', mark)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', mark)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [options.length])
  const canClick = (e: React.MouseEvent) => !keyboardOnly || e.detail === 0
  return <section className="untimed-choice-question">
    <div className="untimed-choice-prompt">{prompt}</div>
    <div className="untimed-choice-options" data-choices={options.length} role="group" aria-label="请选择一个答案">
      {options.map((option, i) => <button key={i} type="button" aria-label={option.label} aria-pressed={selected === i}
        onPointerDown={e => { activation.current = e.pointerType === 'touch' ? 'touch' : 'pointer' }}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') activation.current = 'keyboard' }}
        onClick={e => {
          if (canClick(e)) choose(i, activation.current ?? (e.detail === 0 ? 'assistive' : 'pointer'))
          activation.current = null
        }}><small aria-hidden="true">{'ABCD'[i]}</small>{option.visual ?? option.label}</button>)}
    </div>
    <div className="untimed-choice-actions">
      <button type="button" className="btn-secondary" aria-pressed={selected === null}
        onClick={e => { if (canClick(e)) choose(null, null) }}>暂时不会</button>
      <button type="button" className="btn-primary" disabled={selected === undefined}
        onClick={e => { if (canClick(e)) confirm() }}>确认选择</button>
    </div>
  </section>
}

export function UntimedChoiceTask<Q>(p: Props<Q>) {
  const [mode, setMode] = useState<'intro' | 'eligibility' | 'ineligible' | 'practice' | 'review' | 'stopped' | 'formal'>('intro')
  const [round, setRound] = useState(0)
  const [index, setIndex] = useState(0)
  const [passed, setPassed] = useState(0)
  const [feedback, setFeedback] = useState<{ selected: Answer; interrupted: boolean } | null>(null)
  const [openedBlock, setOpenedBlock] = useState(0)
  const [saving, setSaving] = useState<'idle' | 'pending' | 'error' | 'final-error' | 'done'>('idle')
  const [lastInterrupted, setLastInterrupted] = useState(false)
  const pending = useRef<{ index: number; raw: Record<string, unknown> } | null>(null)
  const confirmed = useRef(-1)
  const busy = useRef(false)
  const total = p.formal.length
  const training = p.practice(round)
  const startPractice = () => { setIndex(0); setPassed(0); setFeedback(null); setMode('practice') }
  const finalize = async () => {
    setSaving('pending')
    try { await p.onTaskComplete?.(); setSaving('done') } catch { setSaving('final-error') }
  }
  const save = async () => {
    const record = pending.current
    if (busy.current || !record) return
    busy.current = true
    setSaving('pending')
    try {
      if (await p.onTrialComplete(record.raw) === false) { setSaving('error'); return }
      confirmed.current = record.index
      pending.current = null
      if (record.index + 1 === total) await finalize()
      else setSaving('idle')
    } catch { setSaving('error') }
    finally { busy.current = false }
  }
  if (mode === 'intro') return <CognitiveTaskIntro title={p.title} description={p.description} example={p.example}
    hint={<>{p.hint} 正式共{total}题，没有倒计时。每题选好后确认，不确定可选「暂时不会」。请留在本页，换窗口会令当前题不计分。
      {p.taskContext.requiredInput === 'KEYBOARD' ? '请使用键盘。' : ''}键盘可用选项上的字母选择，Tab 移动到按钮，回车确认。练习需全部答对，最多三轮。</>}
    onAction={() => p.eligible ? setMode('eligibility') : startPractice()} />
  if (mode === 'eligibility' && p.eligible) return <section className="untimed-choice-question" aria-label="开始前确认">
    <h2>{p.eligible.question}</h2><div className="untimed-choice-actions">
      <button type="button" className="btn-primary" onClick={startPractice}>{p.eligible.confirm}</button>
      <button type="button" className="btn-secondary" onClick={() => setMode('ineligible')}>{p.eligible.decline}</button>
    </div></section>
  if (mode === 'ineligible') return <CognitiveTaskTransition title="本次先不进入练习" description={p.eligible?.stop}
    actionLabel="回看说明" onAction={() => setMode('intro')} />
  if (mode === 'stopped') return <section className="untimed-choice-question"><h2>本次停在练习阶段</h2>
    <p>请和组织者一起检查是否学过这些内容、看清材料并理解怎么作答。</p></section>
  if (mode === 'review' && feedback) {
    const q = training[index], choices = p.options(q), correctIndex = p.answer(q)
    const correct = feedback.selected === correctIndex && !feedback.interrupted
    const last = index + 1 === training.length
    const advance = passed === training.length
    return <CognitivePracticeReview completed={index + 1} total={training.length}
      visual={<div className="untimed-choice-review">{p.prompt(q)}<div>正确选项 {'ABCD'[correctIndex]} {choices[correctIndex].visual ?? choices[correctIndex].label}</div></div>}
      feedback={{ correct, expected: choices[correctIndex].label, actual: feedback.selected === null ? '暂时不会' : choices[feedback.selected].label,
        explanation: (feedback.interrupted ? '本题中途切换了窗口。' : '') + p.explanation(q) }}
      continueLabel={!last ? '继续练习' : advance ? '开始正式测验' : round < 2 ? '重新练习' : '结束练习'}
      onContinue={() => {
        if (!last) { setIndex(index + 1); setMode('practice') }
        else if (advance) setMode('formal')
        else if (round === 2) setMode('stopped')
        else { setRound(round + 1); setMode('intro') }
      }} />
  }
  if (saving === 'error') return <CognitiveTaskTransition title="本题尚未保存" description="原始选择已保留，请重新保存同一条记录。"
    actionLabel="重试保存" onAction={() => { void save() }} />
  if (saving === 'final-error') return <CognitiveTaskTransition title="本次提交尚未确认" description="正式记录已保存，请重新提交。"
    actionLabel="重试提交" onAction={() => { if (!busy.current) { busy.current = true; void finalize().finally(() => { busy.current = false }) } }} />
  if (saving === 'done' || (p.trialIndex >= total && saving !== 'pending')) return <CognitiveTaskCompletionNotice />
  if (saving === 'pending' || p.trialIndex <= confirmed.current) return <p role="status">正在保存本题作答。</p>
  const block = Math.floor(p.trialIndex / (p.breakEvery ?? total))
  if (mode === 'formal' && block > openedBlock) return <CognitiveTaskTransition title="本组已完成"
    description={'已完成 ' + p.trialIndex + ' / ' + total + ' 题。' + (lastInterrupted ? '刚才一题发生中断，已从计分中排除。' : '') + '可以休息，准备好再继续。'}
    actionLabel="开始下一组" onAction={() => setOpenedBlock(block)} />
  const isPractice = mode === 'practice'
  const q = isPractice ? training[index] : p.formal[p.trialIndex]
  return <CognitiveFocusStage ariaLabel={p.title + (isPractice ? '练习' : '正式作答')}
    progress={{ completed: isPractice ? index : p.trialIndex, total: isPractice ? training.length : total }}>
    <Question key={mode + '/' + (isPractice ? index : p.trialIndex)} prompt={p.prompt(q)} options={p.options(q)}
      keyboardOnly={p.taskContext.requiredInput === 'KEYBOARD'} onConfirm={(answer, interrupted, observation) => {
        if (isPractice) {
          if (!interrupted && answer === p.answer(q)) setPassed(n => n + 1)
          setFeedback({ selected: answer, interrupted }); setMode('review')
        } else {
          setLastInterrupted(interrupted)
          pending.current = { index: p.trialIndex, raw: p.payload(q, answer, interrupted, observation) }
          void save()
        }
      }} />
  </CognitiveFocusStage>
}
