export type MathLearningOption = 'A' | 'B' | 'C' | 'D'
export type MathLearningQuestion = { itemId: string; prompt: string; choices: Array<{ key: MathLearningOption; text: string }> }
export type MathLearningStudyCard = {
  ruleId: string; title: string; instruction: string; rule: string; examples: Array<{ input: number; output: number }>
}

export type MathMonitorAction =
  { kind: 'answer'; itemId: string; optionKey: MathLearningOption } |
  { kind: 'judge'; itemId: string; value: number } |
  { kind: 'skipJudgment' | 'skipAnswer'; itemId: string } |
  { kind: 'practice' | 'next' | 'beginStudy' | 'repeatPractice' | 'cannotContinue' | 'interrupt' | 'pause' | 'resume' | 'stop' }

export type MathMonitorView = {
  phase: 'mathMonitorStudy'; index: number; count: number; card: MathLearningStudyCard; remainingMs: number
} | {
  phase: 'mathMonitorRest'; interrupted: boolean; remainingMs: number
} | {
  phase: 'mathMonitorJudgment'; itemId: string; ruleId: string; prompt: string; options: number[]
  index: number; count: number; remainingMs: number
} | {
  phase: 'mathMonitorAnswer'; practice: boolean; item: MathLearningQuestion
  index: number; count: number; remainingMs: number | null
} | {
  phase: 'mathMonitorControl'; step: 'instructions' | 'practiceFeedback' | 'practiceReview' | 'paused'
  canRetry: boolean; ready: boolean; correct?: boolean
}

export const isMathMonitorUnit = (unit: { testType: string; engineVersion: string; scoringVersion: string }) =>
  unit.testType === 'ml_math_monitor' && unit.engineVersion === '1.0.0' && unit.scoringVersion === '1.0.0'

export const isMathMonitorView = (view: { phase: string } | null): view is MathMonitorView =>
  view?.phase === 'mathMonitorStudy' || view?.phase === 'mathMonitorRest' || view?.phase === 'mathMonitorJudgment'
  || view?.phase === 'mathMonitorAnswer' || view?.phase === 'mathMonitorControl'
