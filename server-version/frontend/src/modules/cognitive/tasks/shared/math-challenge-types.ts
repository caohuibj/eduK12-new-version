export type MathChallengeAction =
  { kind: 'answer'; itemId: string; optionKey: 'A' | 'B' | 'C' | 'D' } |
  { kind: 'skip'; itemId: string } |
  { kind: 'chooseOffer'; round: number; side: 'left' | 'right' } |
  { kind: 'practice' | 'next' | 'beginFormal' | 'repeatPractice' | 'cannotContinue' | 'pause' | 'resume' | 'stop' | 'skipOffer' | 'considerOffer' }

export type MathChallengeView = {
  phase: 'mathChallengeItem'; step: 'practice' | 'calibration' | 'execute'; index: number; count: number
  item: { itemId: string; prompt: string; choices: Array<{ key: 'A' | 'B' | 'C' | 'D'; text: string }> }
  remainingMs: number | null
} | {
  phase: 'mathChallengeOffer'; round: number; count: number; promptIdle: boolean; remainingMs: number | null
  choices: Array<{ side: 'left' | 'right'; label: string; points: number; tier: number; maxSeconds: number }>
} | {
  phase: 'mathChallengeControl'; step: 'instructions' | 'practiceFeedback' | 'practiceReview' | 'calibrationComplete' | 'executionFeedback' | 'paused'
  canRetry: boolean; message?: string; feedback?: { correct: boolean | null; points: number }
}

export const isMathChallengeUnit = (unit: { testType: string; engineVersion: string; scoringVersion: string }) =>
  unit.testType === 'ml_math_challenge' && unit.engineVersion === '1.0.0' && unit.scoringVersion === '1.0.0'
