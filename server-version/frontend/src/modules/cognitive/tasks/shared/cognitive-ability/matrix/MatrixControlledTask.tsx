import { useRef, useState } from 'react'
import { MatrixParticipantStep } from './MatrixParticipantStep'
import type { MatrixConstructionEvent, MatrixParticipantItem, MatrixResponse } from './types'

type MatrixAction = { type: 'start' } | { type: 'refresh' } | {
  type: 'commit'
  command: { type: 'answer'; answer: MatrixResponse; elapsedMs: number; constructionEvents?: MatrixConstructionEvent[] }
    | { type: 'skip'; itemId: string } | { type: 'withdraw' }
}
type MatrixView = {
  phase: 'practice' | 'formal' | 'finished'
  position: number
  count: number
  breakSuggested?: boolean
  item: MatrixParticipantItem | null
  endReason: 'COMPLETED' | 'WITHDRAWN' | 'INSTRUCTION_NOT_MET' | null
  practiceFeedback: 'correct' | 'incorrect' | 'repeat' | null
}
export type MatrixStepRequest = { attemptEpoch: number; expectedRevision: number; action: MatrixAction }
export type MatrixStepResponse = { revision: number; status: 'LOCKED' | 'ACTIVE'; view: MatrixView | null }

const feedback = {
  correct: '练习回答正确。',
  incorrect: '请再次观察图形之间的关系。',
  repeat: '请按说明再完成一次练习。',
}

export function MatrixControlledTask({ initialRevision, advance, onLocked }: {
  initialRevision: number
  advance: (action: MatrixAction, revision: number) => Promise<MatrixStepResponse>
  onLocked: () => Promise<void>
}) {
  const busyRef = useRef(false)
  const revision = useRef(initialRevision)
  const presentedAt = useRef(0)
  const constructionTrail = useRef<MatrixConstructionEvent[] | null>([])
  const [view, setView] = useState<MatrixView | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [confirmStop, setConfirmStop] = useState(false)

  async function request(action: MatrixAction) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setFailed(false)
    try {
      const response = await advance(action, revision.current)
      revision.current = response.revision
      setView(response.view)
      presentedAt.current = performance.now()
      constructionTrail.current = []
      if (response.status === 'LOCKED') await onLocked()
    } catch {
      setFailed(true)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  if (failed) return (
    <div className="space-y-3">
      <p role="alert">作答进度暂未确认。</p>
      <button type="button" className="btn-primary" disabled={busy} onClick={() => void request({ type: 'refresh' })}>恢复作答</button>
    </div>
  )
  if (!view) return (
    <div className="space-y-3">
      <p>观察图形之间的关系，完成缺失的一格。先做练习，可以随时结束。</p>
      <button type="button" className="btn-primary" disabled={busy} onClick={() => void request({ type: 'refresh' })}>开始或继续作答</button>
    </div>
  )
  const item = view.item
  if (!item) return <p role="status">正在确认作答记录。</p>
  return (
    <div className="space-y-3" aria-busy={busy}>
      {view.practiceFeedback && <p role="status">{feedback[view.practiceFeedback]}</p>}
      {view.breakSuggested && <p>如需休息，可以暂停后再继续作答。</p>}
      <MatrixParticipantStep key={item.itemId} item={item} index={view.position + 1} total={view.count} disabled={busy || confirmStop}
        onSubmit={answer => request({ type: 'commit', command: {
          type: 'answer', answer, elapsedMs: Math.max(0, Math.round(performance.now() - presentedAt.current)),
          ...(item.stage === 'FORMAL' && constructionTrail.current?.length ? { constructionEvents: constructionTrail.current } : {}),
        } })}
        onSkip={() => request({ type: 'commit', command: { type: 'skip', itemId: item.itemId } })}
        onStop={() => setConfirmStop(true)} onConstructionEvent={event => {
          if (item.stage !== 'FORMAL' || constructionTrail.current === null) return
          if (constructionTrail.current.length === 256) constructionTrail.current = null
          else constructionTrail.current.push(event)
        }} />
      {confirmStop && (
        <div className="flex flex-wrap items-center gap-3">
          <p>结束后将保留已有作答。</p>
          <button type="button" className="btn-secondary" onClick={() => setConfirmStop(false)}>继续作答</button>
          <button type="button" className="btn-primary" onClick={() => {
            setConfirmStop(false)
            void request({ type: 'commit', command: { type: 'withdraw' } })
          }}>确认结束</button>
        </div>
      )}
    </div>
  )
}
