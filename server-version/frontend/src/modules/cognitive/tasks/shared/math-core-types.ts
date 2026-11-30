export type MathCoreChoice = 'A' | 'B' | 'C'
export type MathCoreAction = { kind: 'answer'; itemId: string; choice: MathCoreChoice } | { kind: 'skip'; itemId: string }
  | { kind: 'practice' | 'next' | 'beginFormal' | 'retryPractice' | 'cannotContinue' | 'pause' | 'resume' | 'stop' | 'keepWorking' }

export type MathCoreView = {
  phase: 'mathCoreItem'; practice: boolean; index: number; count: number; idlePrompt: boolean
  item: { itemId: string; prompt: string; choices: Array<{ key: MathCoreChoice; text: string }>; readAloud?: string;
    stimulusImage?: string; stimulusAlt?: string }
} | {
  phase: 'mathCoreControl'; step: 'instructions' | 'practiceFeedback' | 'practiceReview' | 'paused'; canRetry: boolean
  feedback?: { itemId: string; choice: MathCoreChoice | null; answer: MathCoreChoice; explanation: string }
}

export function isMathCoreUnit(unit: { testType: string; engineVersion: string; scoringVersion: string }) {
  return ['ml_number_relations', 'ml_representation_model', 'ml_reasoning_evidence'].includes(unit.testType)
    && unit.engineVersion === '1.0.0' && unit.scoringVersion === '1.0.0'
}
