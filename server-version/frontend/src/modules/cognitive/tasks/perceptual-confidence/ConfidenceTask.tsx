import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveTaskIntro } from '../shared/CognitiveTaskPresentation'
import { CognitiveFocusStage } from '../shared/CognitiveFocusStage'
import { ConfidenceItem, PatchPair, type RecordRow } from './ConfidenceItem'
import { formalItems, type Item } from './protocol'
import './pc.css'

const example: Item = { target: 'right', strength: 65, stimulusId: 'pc-illustration' }
const practiceSides = ['right', 'left', 'left', 'right'] as const
type View = 'intro' | 'practice' | 'feedback' | 'formal' | 'saving' | 'retry' | 'interval' | 'break' | 'paused' | 'blocked' | 'final' | 'final-retry'

export function ConfidenceTask({ taskContext, trialIndex, onTrialComplete, onTaskComplete }: CognitiveTaskProps) {
  const total = Number(taskContext.config.totalTrials)
  const items = useMemo(() => formalItems(taskContext.randomSeed, total), [taskContext.randomSeed, total])
  const exampleBox = useRef<HTMLElement>(null)
  const [fits, setFits] = useState(true)
  const [previewReady, setPreviewReady] = useState(false)
  const [previewAttempt, setPreviewAttempt] = useState(0)
  const [view, setView] = useState<View>('intro')
  const [round, setRound] = useState(0), [practiceIndex, setPracticeIndex] = useState(0)
  const [hits, setHits] = useState(0), [pairs, setPairs] = useState(0), [feedback, setFeedback] = useState('')
  useEffect(() => {
    const box = exampleBox.current
    if (view !== 'intro' || !box) return
    const measure = () => { const width = box.getBoundingClientRect().width; setFits(width >= 280) }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(box); window.addEventListener('resize', measure)
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure) }
  }, [view])
  const pending = useRef<{ row: RecordRow; index: number } | null>(null)
  const busy = useRef(false)
  const passed = pairs === 4 && hits >= 3
  const keyboardOnly = taskContext.requiredInput === 'KEYBOARD'
  const practice = useMemo<Item>(() => ({ target: practiceSides[practiceIndex], strength: 45,
    stimulusId: taskContext.randomSeed + ':practice:' + round + ':' + practiceIndex }),
  [taskContext.randomSeed, round, practiceIndex])

  async function finalize() {
    setView('final')
    try { await onTaskComplete?.() } catch { setView('final-retry') }
  }
  async function persist() {
    const record = pending.current
    if (!record || busy.current) return
    busy.current = true
    setView('saving')
    try {
      if (await onTrialComplete(record.row) === false) { setView('retry'); return }
      pending.current = null
      if (record.index + 1 === total) { await finalize(); return }
      if (record.row.interrupted) setView('paused')
      else if ((record.index + 1) % 60 === 0) setView('break')
      else setView('interval')
    } catch { setView('retry') }
    finally { busy.current = false }
  }
  useEffect(() => {
    if (view !== 'interval') return
    const timer = window.setTimeout(() => setView('formal'), 1000)
    return () => window.clearTimeout(timer)
  }, [view])

  function practiceDone(row: RecordRow) {
    const complete = row.confidence !== null && !row.interrupted
    const correct = row.choice === practice.target
    if (complete) { setPairs(n => n + 1); if (correct) setHits(n => n + 1) }
    const side = practice.target === 'right' ? '右边' : '左边'
    setFeedback(row.interrupted ? '图案显示或作答被中断，本题没有计为完整练习。' : !complete ? '本题跳过了一步。练习需要既选位置又选把握。' :
      (correct ? '位置选对了。' : '再留意图案中重复出现的竖条。') + '条纹在' + side + '。你选择的信心档已记录。')
    setView('feedback')
  }
  function startPractice() {
    setHits(0); setPairs(0); setPracticeIndex(0); setView('practice')
  }
  if (view === 'intro') return <CognitiveTaskIntro title="知觉判断与信心"
    description={<p>看中央十字。随后会短暂出现两块灰色图案。图案消失后，先选有竖条纹的一侧，再说你有多大把握。</p>}
    disabled={!fits || !previewReady} example={<section ref={exampleBox} aria-label="条纹示例">{fits ? <><PatchPair key={previewAttempt} item={example} onDraw={setPreviewReady} />{!previewReady && <><p role="alert">浏览器尚未绘制出示例图案。</p><button type="button" className="btn-secondary" onClick={() => setPreviewAttempt(n => n + 1)}>重试图示</button></>}</> : <p role="alert">屏幕太窄，不能按原尺寸并排显示图案。请横屏或使用较大屏幕。</p>}<p>示例中右边有竖条纹，左边只有杂点。请先选「右边」，再按自己的感觉选一档。</p></section>}
    hint={<><p>1 是猜的，4 是很确定。信心没有标准答案。用左右方向键选位置、数字 1 到 4 选信心，{keyboardOnly ? '本次请使用键盘。' : '也可以点击或轻触按钮。'}</p>
      <p>先做4道带反馈的练习，每题都回答两步，位置至少答对3题。正式共 {total} 题，不限作答时间。</p></>}
    onAction={startPractice} />
  if (view === 'blocked') return <div className="card pc-task p-5"><p>三组练习已结束，正式测验未开始。</p></div>
  if (view === 'feedback') return <div className="card pc-task p-5"><h3>练习反馈</h3><p>{feedback}</p>
    {practiceIndex < 3 ? <button className="btn-primary" onClick={() => { setPracticeIndex(n => n + 1); setView('practice') }}>下一道练习</button>
      : passed ? <button className="btn-primary" onClick={() => setView('formal')}>开始正式测验</button>
      : <><p>本组完成 {pairs}/4 次配对，位置答对 {hits}/4 题。</p>
        <button className="btn-secondary" onClick={() => { setRound(r => r + 1); setView(round < 2 ? 'intro' : 'blocked') }}>{round < 2 ? '重新看说明' : '结束练习'}</button></>}
  </div>
  if (view === 'practice') return <div className="card pc-task pc-practice p-5"><p>练习 · 第 {practiceIndex + 1} / 4 题</p>
    <ConfidenceItem key={practice.stimulusId} item={practice} practice keyboardOnly={keyboardOnly} onDone={practiceDone} /></div>
  return <CognitiveFocusStage ariaLabel="知觉判断与信心正式测验" progress={{ completed: trialIndex, total }}>
    <div className="card pc-task p-5" aria-live="polite">
      {view === 'formal' && items[trialIndex] && <><p>第 {trialIndex + 1} / {total} 题</p>
        <ConfidenceItem key={items[trialIndex].stimulusId} item={items[trialIndex]} practice={false} keyboardOnly={keyboardOnly} onDone={row => {
          pending.current = { row, index: trialIndex }; void persist()
        }} /></>}
      {view === 'saving' && <p>正在保存本题…</p>}
      {view === 'interval' && <p>准备下一题</p>}
      {(view === 'paused' || view === 'break') && <><p>{view === 'paused' ? '刚才的图案显示或作答被中断，这道题已记下。准备好后继续下一题。' : '这一组已完成，可以休息片刻。'}</p><button className="btn-primary" onClick={() => setView('formal')}>继续测验</button></>}
      {view === 'retry' && <><p>本题尚未保存，原回答已保留。</p><button className="btn-secondary" onClick={() => void persist()}>重试保存</button></>}
      {view === 'final' && <p>正在生成本次报告…</p>}
      {view === 'final-retry' && <button className="btn-secondary" onClick={() => void finalize()}>重试提交结果</button>}
    </div></CognitiveFocusStage>
}
