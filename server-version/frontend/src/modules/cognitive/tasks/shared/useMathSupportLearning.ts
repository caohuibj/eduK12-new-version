import { useCallback, useEffect, useRef, useState } from 'react'
import type { LearningStepRequest, LearningStepResponse } from './LearningExperimentTask'

export type MathSupportLearningProps = {
  initialRevision: number
  advance: (action: LearningStepRequest['action'], revision: number) => Promise<LearningStepResponse>
  onLocked: () => Promise<void>
}
type StepView = NonNullable<LearningStepResponse['view']>

export function useMathSupportLearning<View extends StepView>(
  { initialRevision, advance, onLocked }: MathSupportLearningProps,
  accepts: (view: StepView | null) => view is View,
  timedAction?: (view: View, visibleMs: number) => LearningStepRequest['action'],
) {
  const dependencies = useRef({ advance, onLocked, accepts })
  dependencies.current = { advance, onLocked, accepts }
  const revision = useRef(initialRevision)
  const sending = useRef(false)
  const [view, setView] = useState<View>()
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
      } else if (dependencies.current.accepts(result.view)) {
        setView(result.view)
        if (action.type === 'commit') setChoice(undefined)
      } else throw new Error('Missing math support learning step')
    } catch {
      setFailed(true)
    } finally {
      setWaiting(false)
      sending.current = false
    }
  }, [])

  useEffect(() => {
    if (!view || !('remainingMs' in view) || typeof view.remainingMs !== 'number') return
    const shownAt = performance.now()
    const timer = window.setTimeout(() =>
      void send(timedAction?.(view, performance.now() - shownAt) ?? { type: 'refresh' }), view.remainingMs + 100)
    return () => window.clearTimeout(timer)
  }, [send, view, timedAction])

  return { view, waiting, failed, choice, setChoice, send,
    commit: (command: Extract<LearningStepRequest['action'], { type: 'commit' }>['command']) =>
      void send({ type: 'commit', command }) }
}
