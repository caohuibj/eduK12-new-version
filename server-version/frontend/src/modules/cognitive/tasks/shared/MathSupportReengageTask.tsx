import { useCallback, useEffect, useRef, useState } from 'react'
import type { LearningStepRequest, LearningStepResponse } from './LearningExperimentTask'
import type { MathReengageAction, MathReengageView } from './math-reengage-types'

type Props = {
  initialRevision: number
  advance: (action: LearningStepRequest['action'], revision: number) => Promise<LearningStepResponse>
  onLocked: () => Promise<void>
}

export function MathSupportReengageTask({ initialRevision, advance, onLocked }: Props) {
  const dependencies = useRef({ advance, onLocked })
  dependencies.current = { advance, onLocked }
  const revision = useRef(initialRevision)
  const sending = useRef(false)
  const [view, setView] = useState<MathReengageView>()
  const [waiting, setWaiting] = useState(false)
  const [failed, setFailed] = useState(false)
  const [choice, setChoice] = useState<'A' | 'B' | 'C' | 'D'>()

  const send = useCallback(async (action: LearningStepRequest['action']) => {
    if (sending.current) return
    sending.current = true
    setWaiting(true)
    setFailed(false)
    try {
      const result = await dependencies.current.advance(action, revision.current)
      revision.current = result.revision
      if (result.status === 'LOCKED') {
        setView(undefined)
        await dependencies.current.onLocked()
      } else if (result.view?.phase === 'mathReengageItem' || result.view?.phase === 'mathReengageDecision'
        || result.view?.phase === 'mathReengageControl') {
        setView(result.view)
        if (action.type === 'commit') setChoice(undefined)
      } else throw new Error('Missing math reengagement step')
    } catch {
      setFailed(true)
    } finally {
      setWaiting(false)
      sending.current = false
    }
  }, [])

  useEffect(() => {
    if (view?.phase !== 'mathReengageItem' || view.remainingMs === null) return
    const timer = window.setTimeout(() => void send({ type: 'refresh' }), view.remainingMs + 100)
    return () => window.clearTimeout(timer)
  }, [send, view])

  const commit = (command: MathReengageAction) => void send({ type: 'commit', command })
  return <fieldset className="space-y-4" disabled={waiting}>
    {failed && <div role="alert" className="space-y-2">
      <p>进度暂未读回。</p>
      <button type="button" className="btn-secondary min-h-11" onClick={() => void send({ type: 'refresh' })}>刷新当前进度</button>
    </div>}
    {!view && <>
      <p>这是一段数学小练习。你可以跳过、休息或结束。</p>
      <button type="button" className="btn-primary min-h-11" onClick={() => void send({ type: 'start' })}>进入活动</button>
    </>}
    {view?.phase === 'mathReengageItem' && <>
      <legend className="text-sm text-slate-600">{view.practice ? '练习' : view.retry ? '再试一次' : '正式作答'} {view.index} / {view.count}</legend>
      <p className="text-lg font-medium">{view.item.prompt}</p>
      {view.hint && <p className="rounded-lg border border-teal-200 p-3" role="note">{view.hint}</p>}
      <div role="group" aria-label="本题选项" className="grid gap-2">
        {view.item.choices.map(option => <button key={option.key} type="button"
          className="btn-secondary min-h-11 w-full text-left aria-pressed:border-teal-700 aria-pressed:bg-teal-50"
          aria-pressed={choice === option.key} onClick={() => setChoice(option.key)}>{option.text}</button>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary min-h-11" disabled={!choice}
          onClick={() => choice && commit({ kind: 'answer', itemId: view.item.itemId, optionKey: choice })}>确认本题</button>
        <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'skip', itemId: view.item.itemId })}>跳过本题</button>
      </div>
    </>}
    {view?.phase === 'mathReengageDecision' && <div className="space-y-3">
      <p role="status">{view.message}</p>
      <div className="grid gap-2">
        {view.choices.map(option => <button key={option.key} type="button" className="btn-secondary min-h-11 text-left"
          onClick={() => commit({ kind: 'choose', itemId: view.itemId, selection: option.key })}>{option.label}</button>)}
      </div>
    </div>}
    {view?.phase === 'mathReengageControl' && <div className="space-y-3">
      {view.message && <p role="status">{view.message}</p>}
      {view.step === 'instructions' && <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'practice' })}>开始练习</button>}
      {(view.step === 'practiceFeedback' || view.step === 'feedback') &&
        <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'next' })}>继续</button>}
      {view.step === 'practiceReview' && <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'beginFormal' })}>开始正式作答</button>
        {view.canRetry
          ? <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'repeatPractice' })}>再练习一次</button>
          : <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'cannotContinue' })}>这次先不做</button>}
      </div>}
      {view.step === 'paused' && <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'resume' })}>继续作答</button>}
    </div>}
    {view && <div className="flex flex-wrap gap-2">
      {(view.phase !== 'mathReengageControl' || view.step !== 'paused') &&
        <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'pause' })}>休息一下</button>}
      <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'stop' })}>结束本活动</button>
    </div>}
  </fieldset>
}
