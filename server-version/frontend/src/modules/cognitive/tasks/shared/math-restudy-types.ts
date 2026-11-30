import type { MathLearningOption, MathLearningQuestion, MathLearningStudyCard } from './math-monitor-types'

export type MathRestudyAction =
  { kind: 'startPractice' | 'nextPractice' | 'beginRound' | 'resumeRound' | 'interrupt' | 'stop' } |
  { kind: 'answer'; itemId: string; optionKey: MathLearningOption } |
  { kind: 'skip'; itemId: string } |
  { kind: 'completeCard'; cardToken: string; visibleMs: number } |
  { kind: 'viewFeedback'; round: 1 | 2; itemId: string } |
  { kind: 'startRestudy'; round: 1 | 2; indices?: number[] }

type MathRestudyStatus = 'ANSWERED' | 'SKIPPED' | 'TIMEOUT' | 'INTERRUPTED' | 'SEGMENT_TIME_LIMIT' | 'NOT_REACHED'
export type MathRestudyFeedbackDetail = {
  phase: 'mathRestudyFeedbackDetail'; round: 1 | 2; itemId: string; ruleId: string
  selectedText: string | null; status: MathRestudyStatus; correctText: string
}
export type MathRestudyView = {
  phase: 'mathRestudyControl'; step: 'instructions' | 'round_ready' | 'round_break'
} | {
  phase: 'mathRestudyPractice'; index: number; count: number; item: MathLearningQuestion
} | {
  phase: 'mathRestudyPracticeFeedback'; correct: boolean; correctText: string
} | {
  phase: 'mathRestudyStudy'; round: 1 | 2; index: number; count: number; initial: boolean
  card: MathLearningStudyCard; cardToken: string; remainingMs: number; duration: number
} | {
  phase: 'mathRestudyQuestion'; round: 1 | 2; index: number; count: number; step: 'pretest' | 'posttest'
  item: MathLearningQuestion; remainingMs: number
} | {
  phase: 'mathRestudyFeedback'; round: 1 | 2; condition: 'self' | 'assigned'; count: number
  rows: Array<{ ruleId: string; itemId: string; index: number; status: MathRestudyStatus }>; remainingMs: number
}

export const isMathRestudyUnit = (unit: { testType: string; engineVersion: string; scoringVersion: string }) =>
  unit.testType === 'ml_math_restudy' && unit.engineVersion === '1.0.0' && unit.scoringVersion === '1.0.0'

export function isMathRestudyView(view: { phase: string } | null): view is MathRestudyView {
  return view?.phase === 'mathRestudyControl' || view?.phase === 'mathRestudyPractice' || view?.phase === 'mathRestudyPracticeFeedback'
    || view?.phase === 'mathRestudyStudy' || view?.phase === 'mathRestudyQuestion' || view?.phase === 'mathRestudyFeedback'
}
