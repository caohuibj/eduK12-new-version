import { useRef, useState } from 'react'
import { ReasoningItemStage } from './ReasoningItemStage'
import type { ReasoningItemView, ReasoningObservation } from './types'

export type ReasoningAction = { type: 'start' } | { type: 'refresh' } | {
  type: 'commit'
  command: { type: 'observe'; observation: ReasoningObservation; demonstratedUnderstanding?: boolean }
    | { type: 'withdraw' }
    | { type: 'audio-start' | 'audio-end'; itemId: string }
}
type ReasoningView = {
  kind: 'cognitiveAbilityReasoning'
  phase: 'practice' | 'formal' | 'finished'
  position: number
  count: number
  practiceFeedback: 'correct' | 'incorrect' | 'repeat' | null
  item: ReasoningItemView | null
  assets: Readonly<Record<string, { src: string }>>
  endReason: 'COMPLETED' | 'WITHDRAWN' | 'INSTRUCTION_NOT_MET' | null
  assessorMode: 'SELF' | 'EXAMINER' | 'DEMONSTRATION'
}
export type ReasoningStepRequest = { attemptEpoch: number; expectedRevision: number; action: ReasoningAction }
export type ReasoningStepResponse = { revision: number; status: 'LOCKED' | 'ACTIVE'; view: ReasoningView | null }

const practiceFeedback = {
  correct: '练习已通过。',
  incorrect: '请确认题目要求。',
  repeat: '请在重新说明后再完成一次练习。',
}

export function ReasoningControlledTask({ initialRevision, advance, onLocked }: {
  initialRevision: number
  advance: (action: ReasoningAction, revision: number) => Promise<ReasoningStepResponse>
  onLocked: () => Promise<void>
}) {
  const revision = useRef(initialRevision)
  const inFlight = useRef(false)
  const [view, setView] = useState<ReasoningView | null>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [confirmStop, setConfirmStop] = useState(false)

  async function request(action: ReasoningAction) {
    if (inFlight.current) return false
    inFlight.current = true
    setSaving(true)
    setFailed(false)
    try {
      const response = await advance(action, revision.current)
      revision.current = response.revision
      setView(response.view)
      if (response.status === 'LOCKED') await onLocked()
      return true
    } catch {
      setFailed(true)
      return false
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  return <div className="space-y-3" aria-busy={saving}>
    {failed && <div className="space-y-2">
      <p role="alert">作答进度暂未确认。</p>
      <button type="button" className="btn-secondary" disabled={saving} onClick={() => void request({ type: 'refresh' })}>读取作答进度</button>
    </div>}
    {!view && !failed && <button type="button" className="btn-primary" disabled={saving} onClick={() => void request({ type: 'start' })}>
      开始或继续作答
    </button>}
    {view?.practiceFeedback && <p role="status">{practiceFeedback[view.practiceFeedback]}</p>}
    {view?.item && <>
      <p>{view.phase === 'practice' ? '练习' : '正式作答'} {view.position + 1} / {view.count}</p>
      <ReasoningItemStage item={view.item} assessorMode={view.assessorMode} practice={view.phase === 'practice'}
        resolveAsset={assetId => view.assets[assetId]}
        onAudioEvent={(type, itemId) => request({ type: 'commit', command: { type, itemId } })}
        onObserve={(observation, demonstratedUnderstanding) =>
          request({ type: 'commit', command: {
            type: 'observe', observation, ...(demonstratedUnderstanding !== undefined && { demonstratedUnderstanding }),
          } })} />
      {!confirmStop && <button type="button" className="btn-secondary" disabled={saving} onClick={() => setConfirmStop(true)}>结束作答</button>}
    </>}
    {view?.endReason === 'INSTRUCTION_NOT_MET' && <p role="status">练习尚未达到要求，正式作答未开始。</p>}
    {confirmStop && view?.item && <div className="flex flex-wrap gap-2" role="group" aria-label="确认结束">
      <p>结束后会保留已记录的作答。</p>
      <button type="button" className="btn-secondary" disabled={saving} onClick={() => setConfirmStop(false)}>继续作答</button>
      <button type="button" className="btn-primary" disabled={saving} onClick={() => {
        setConfirmStop(false)
        void request({ type: 'commit', command: { type: 'withdraw' } })
      }}>确认结束</button>
    </div>}
  </div>
}
