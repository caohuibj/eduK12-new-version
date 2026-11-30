type Choice = 'A' | 'B' | 'C' | 'D'
type ContinueChoice = 'retry' | 'hint_retry' | 'skip'
export type MathReengageAction =
  { kind: 'answer'; itemId: string; optionKey: Choice } |
  { kind: 'skip' | 'timeout'; itemId: string } |
  { kind: 'choose'; itemId: string; selection: ContinueChoice } |
  { kind: 'practice' | 'next' | 'beginFormal' | 'repeatPractice' | 'cannotContinue' | 'pause' | 'resume' | 'stop' }

export type MathReengageView = {
  phase: 'mathReengageItem'; practice: boolean; retry: boolean; index: number; count: number
  item: { itemId: string; prompt: string; choices: Array<{ key: Choice; text: string }> }
  remainingMs: number | null; hint?: string
} | {
  phase: 'mathReengageDecision'; itemId: string; message: string; choices: Array<{ key: ContinueChoice; label: string }>
} | {
  phase: 'mathReengageControl'; step: 'instructions' | 'practiceFeedback' | 'practiceReview' | 'feedback' | 'paused'
  canRetry: boolean; message?: string
}
export const isMathReengageUnit = (unit: { testType: string; engineVersion: string; scoringVersion: string }) =>
  unit.testType === 'ml_math_reengage' && unit.engineVersion === '1.0.0' && unit.scoringVersion === '1.0.0'
