import { useEffect, useRef, useState } from 'react'
import type { LearningStepRequest, LearningStepResponse } from './LearningExperimentTask'
import type { MathCoreAction, MathCoreChoice, MathCoreView } from './math-core-types'

type Props = {
  initialRevision: number
  advance: (action: LearningStepRequest['action'], revision: number) => Promise<LearningStepResponse>
  onLocked: () => Promise<void>
}

export function MathSupportCoreTask({ initialRevision, advance, onLocked }: Props) {
  const revision = useRef(initialRevision)
  const busy = useRef(false)
  const [waiting, setWaiting] = useState(false)
  const [failure, setFailure] = useState(false)
  const [view, setView] = useState<MathCoreView | null>(null)
  const [selected, setSelected] = useState<MathCoreChoice | null>(null)
  const [promptIdle, setPromptIdle] = useState(false)
  const advanceRef = useRef(advance)
  const lockedRef = useRef(onLocked)
  advanceRef.current = advance
  lockedRef.current = onLocked

  async function send(action: LearningStepRequest['action']) {
    if (busy.current) return
    busy.current = true
    setWaiting(true)
    setFailure(false)
    try {
      const response = await advanceRef.current(action, revision.current)
      revision.current = response.revision
      if (response.status === 'LOCKED') {
        setView(null)
        await lockedRef.current()
      } else {
        if (response.view?.phase !== 'mathCoreItem' && response.view?.phase !== 'mathCoreControl')
          throw new Error('No math support step returned')
        setView(response.view)
        if (action.type === 'commit') setSelected(null)
      }
    } catch {
      setFailure(true)
    } finally {
      busy.current = false
      setWaiting(false)
    }
  }

  useEffect(() => {
    if (view?.phase !== 'mathCoreItem') return
    setPromptIdle(view.idlePrompt)
    const promptTimer = window.setTimeout(() => setPromptIdle(true), 120_000)
    const pauseTimer = window.setTimeout(() => void send({ type: 'refresh' }), 300_000)
    return () => {
      window.clearTimeout(promptTimer)
      window.clearTimeout(pauseTimer)
    }
  }, [view])

  const commit = (command: MathCoreAction) => void send({ type: 'commit', command })
  if (!view) return (
    <div className="space-y-3">
      <p>请按自己的想法选择。不会的题可以跳过，作答快慢不计分。</p>
      {failure ? <p role="alert">进度暂未读回，请重试。</p> : null}
      <button type="button" className="btn-primary min-h-11" disabled={waiting} onClick={() => void send({ type: 'start' })}>进入活动</button>
    </div>
  )
  return (
    <fieldset className="space-y-4" disabled={waiting}>
      {failure ? <p role="alert">进度暂未读回，请再次选择或刷新。</p> : null}
      {view.phase === 'mathCoreItem' ? (
        <>
          <legend className="text-sm text-slate-600">{view.practice ? '练习' : '正式作答'} {view.index} / {view.count}</legend>
          <p className="text-lg font-medium">{view.item.prompt}</p>
          {view.item.stimulusImage ? <img className="h-auto max-w-full" src={view.item.stimulusImage} alt={view.item.stimulusAlt ?? ''} /> : null}
          {view.item.readAloud ? <details><summary>逐字朗读文本</summary><p>{view.item.readAloud}</p></details> : null}
          <div role="group" aria-label="本题选项" className="grid gap-2">
            {view.item.choices.map(option => (
              <button key={option.key} type="button" className="btn-secondary min-h-11 w-full text-left aria-pressed:border-emerald-700 aria-pressed:bg-emerald-50"
                aria-pressed={option.key === selected} onClick={() => setSelected(option.key)}>
                {option.text}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary min-h-11" disabled={!selected}
              onClick={() => selected && commit({ kind: 'answer', itemId: view.item.itemId, choice: selected })}>确认本题</button>
            <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'skip', itemId: view.item.itemId })}>跳过本题</button>
          </div>
          {promptIdle ? <div role="status" className="space-y-2 rounded-lg border p-3"><p>要继续、休息或结束吗？</p>
            <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'keepWorking' })}>继续本题</button>
          </div> : null}
        </>
      ) : (
        <div className="space-y-3">
          {view.step === 'instructions' ? <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'practice' })}>开始练习</button> : null}
          {view.feedback ? <div className="space-y-2"><p>{view.feedback.explanation}</p>
            <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'next' })}>继续</button>
          </div> : null}
          {view.step === 'practiceReview' ? <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'beginFormal' })}>明白怎样答题，开始正式作答</button>
            {view.canRetry
              ? <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'retryPractice' })}>再练习一次</button>
              : <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'cannotContinue' })}>这次先不做</button>}
          </div> : null}
          {view.step === 'paused' ? <button type="button" className="btn-primary min-h-11" onClick={() => commit({ kind: 'resume' })}>继续作答</button> : null}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {view.phase !== 'mathCoreControl' || view.step !== 'paused' ? (
          <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'pause' })}>休息一下</button>
        ) : null}
        <button type="button" className="btn-secondary min-h-11" onClick={() => commit({ kind: 'stop' })}>结束本活动</button>
      </div>
    </fieldset>
  )
}
