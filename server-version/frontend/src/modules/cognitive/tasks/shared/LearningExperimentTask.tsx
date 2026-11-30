import { isMathRestudyView, type MathRestudyAction, type MathRestudyFeedbackDetail, type MathRestudyView } from './math-restudy-types'
import { isMathMonitorView, type MathMonitorAction, type MathMonitorView } from './math-monitor-types'
import type { MathChallengeAction, MathChallengeView } from './math-challenge-types'
import type { MathReengageAction, MathReengageView } from './math-reengage-types'
import type { MathCoreAction, MathCoreView } from './math-core-types'
import type { ReasoningAction, ReasoningView } from './reasoning-types'
import { useRef, useState } from 'react'
import type { LearningTask } from './learning-slot'
import {
  LearningExperimentGuide, LearningExperimentStep, type LearningExperimentAction, type LearningExperimentView, type RestudyAnswerDetail,
} from './LearningExperimentStep'

type StepAction = { type: 'start' | 'present' | 'refresh' } | { type: 'commit'; command: LearningExperimentAction | ReasoningAction | MathCoreAction | MathReengageAction | MathChallengeAction | MathMonitorAction | MathRestudyAction }
export type LearningStepRequest = { action: StepAction; expectedRevision: number; attemptEpoch: number }
export type LearningStepResponse = { revision: number; status: 'ACTIVE' | 'LOCKED'; view: LearningExperimentView | RestudyAnswerDetail | ReasoningView | MathCoreView | MathReengageView | MathChallengeView | MathMonitorView | MathRestudyView | MathRestudyFeedbackDetail | null }

export function LearningExperimentTask({ task, initialRevision, advance, onLocked }: {
  task: LearningTask
  initialRevision: number
  advance: (action: StepAction, revision: number) => Promise<LearningStepResponse>
  onLocked: () => Promise<void>
}) {
  const revision = useRef(initialRevision)
  const inFlight = useRef(false)
  const [screen, setScreen] = useState<{ view: LearningExperimentView; revision: number } | null>(null)
  const [detail, setDetail] = useState<RestudyAnswerDetail | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function call(action: StepAction) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setDetail(null)
    try {
      let result = await advance(action, revision.current)
      revision.current = result.revision
      if (result.status === 'ACTIVE' && !result.view) {
        result = await advance({ type: 'present' }, revision.current)
        revision.current = result.revision
      }
      if (result.status === 'LOCKED') {
        setScreen(null)
        await onLocked()
      } else if (result.view?.phase === 'restudyAnswerDetail') setDetail(result.view)
      else if (result.view && result.view.phase !== 'reasoningItem' && result.view.phase !== 'reasoningControl'
        && result.view.phase !== 'mathCoreItem' && result.view.phase !== 'mathCoreControl'
        && result.view.phase !== 'mathReengageItem' && result.view.phase !== 'mathReengageDecision'
        && result.view.phase !== 'mathReengageControl' && result.view.phase !== 'mathChallengeItem'
        && result.view.phase !== 'mathChallengeOffer' && result.view.phase !== 'mathChallengeControl' && !isMathMonitorView(result.view) && !isMathRestudyView(result.view)
        && result.view.phase !== 'mathRestudyFeedbackDetail') setScreen({ view: result.view, revision: result.revision })
      else throw new Error('缺少服务端任务步骤')
    } catch {
      setScreen(null)
      setFailed(true)
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  if (failed) return <section role="alert">
    <p>步骤未确认。请刷新本页，系统会保留已记录的作答并锁定中断状态。</p>
  </section>
  if (!screen) return <LearningExperimentGuide task={task} disabled={busy} start={() => void call({ type: 'start' })} />
  return <LearningExperimentStep view={screen.view} revision={screen.revision} answerDetail={detail}
    disabled={busy} send={command => void call({ type: 'commit', command })} />
}
