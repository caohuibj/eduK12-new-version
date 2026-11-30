const taskKeys = {
  stu_emotion_context: 'H01',
  stu_gifted_dynamic: 'G04', stu_math_structure: 'G05', stu_science_evidence: 'G06', stu_creative_problem: 'G07',
} as const
export type SpecialtyTask = typeof taskKeys[keyof typeof taskKeys]
export type SpecialtyChoice = 'A' | 'B' | 'C' | 'D'
type WorkResponse = { text: string } | { ideas: string[] }
type Stage = 'PRE' | 'DEMO' | 'GUIDED' | 'NEAR' | 'FAR' | 'DELAY'
type RuleValue = number | number[]
type Domain = 'S' | 'N'
type Choice<Value> = { id: SpecialtyChoice; value: Value }
type Prompt = { id: string; stem: string }
type Traversal = { index: number; total: number; timeLeftMs: number }
type DynamicItem = Prompt & { domain: Domain; representation: string; options: Choice<RuleValue>[];
  input: number[]; mapping?: string[]; applications: number; examples?: { input: number[]; output: RuleValue }[] }
type DynamicTrial = Traversal & { item: DynamicItem; domain: Domain; stage: Stage }
type ScienceItem =
  | (Prompt & { stage: 'DESIGN'; stimulus: { factors: string[]; levels: string[]; outcome: string }; options: Choice<number[][]>[] })
  | (Prompt & { stage: 'EVIDENCE'; stimulus: { factor: string; means: number[]; n: number[] }; options: Choice<string>[] })
type WorkItem =
  | (Prompt & { task: 'G07'; stage: 'DIVERGE'; stimulus: { timeSec: number; maxIdeas: number; maxCharsPerIdea: number } })
  | (Prompt & { task: 'G05' | 'G07'; stage: 'FORMAL' | 'REVISE' | 'DESIGN'; stimulus: { maxChars: number } })
export type SpecialtyView =
  | { kind: 'emotionControl'; phase: 'feedback' | 'retry' | 'ready' | 'paused'; correct: boolean | null }
  | (Traversal & { kind: 'emotionItem'; practice: boolean; item: { id: string; question: string; scene: string; options: Choice<string>[] } })
  | { kind: 'dynamicControl'; screen: 'practice' | 'practiceReview' | 'transition'; stage: Stage; domain: Domain }
  | (DynamicTrial & { kind: 'dynamicObjective' })
  | (DynamicTrial & { kind: 'dynamicDemo'; solution: RuleValue; instruction: string; notBeforeMs: number })
  | (DynamicTrial & { kind: 'dynamicGuided'; reviewing: boolean; hints: string[]; tries: number;
      lastWasCorrect: boolean | null; solution: RuleValue | null })
  | { kind: 'scienceControl'; phase: 'practice' | 'practiceReview' | 'ready' | 'between' | 'paused';
      practiceIndex: 0 | 1; practicedCorrect: boolean | null; retry: boolean; recorded: number; total: number }
  | (Traversal & { kind: 'scienceItem'; item: ScienceItem })
  | { kind: 'workControl'; phase: 'guide' | 'between' | 'paused'; task: 'G05' | 'G07'; recorded: number; total: number }
  | (Traversal & { kind: 'workItem'; item: WorkItem })

export type SpecialtyAction = { kind: 'answer'; itemId: string; choice: SpecialtyChoice }
  | { kind: 'practice'; option: Exclude<SpecialtyChoice, 'D'> }
  | { kind: 'submitWork'; itemId: string; response: WorkResponse }
  | { kind: 'next' | 'stop' | 'skip' | 'timeout' | 'focusLoss' | 'pause' | 'ambiguous' | 'practiceDone' | 'hint' | 'confirmUnderstanding' }

export function specialtyTaskForUnit(unit: { testType: string; engineVersion: string; scoringVersion: string }): SpecialtyTask | undefined {
  if (unit.engineVersion !== '1.0.0' || unit.scoringVersion !== '1.0.0'
    || !Object.prototype.hasOwnProperty.call(taskKeys, unit.testType)) return
  return taskKeys[unit.testType as keyof typeof taskKeys]
}
