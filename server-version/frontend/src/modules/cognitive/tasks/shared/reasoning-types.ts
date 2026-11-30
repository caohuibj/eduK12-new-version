const reasoningKeys = { stu_matrix_hc: 'G01', stu_logic_hc: 'G02', stu_rotation_hc: 'G03' } as const
export type ReasoningTask = typeof reasoningKeys[keyof typeof reasoningKeys]
export type ReasoningChoice = 'A' | 'B' | 'C' | 'D'
export type Voxel = [number, number, number]

type Item<T extends ReasoningTask, V> = {
  task: T
  id: string
  title: string
  stage: 'PRACTICE' | 'FORMAL'
  timeLimitMs: number
  options: { id: ReasoningChoice; value: V }[]
}
type Tile = [number, number, number, number]
export type ReasoningItem = (Item<'G01', Tile> & { cells: (Tile | null)[][] })
  | (Item<'G02', string[]> & { actors: string[]; constraints: { type: 'before' | 'immediateBefore' | 'adjacent' | 'notAdjacent'; x: string; y: string }[] })
  | (Item<'G03', Voxel[]> & { voxels: Voxel[]; axis: 'X' | 'Y' | 'Z'; quarterTurnsCCWRightHand: 1 | 3 })

export type ReasoningView = {
  phase: 'reasoningItem'
  item: ReasoningItem
  timeLeftMs: number
  index: number
  total: number
  practice: boolean
} | {
  phase: 'reasoningControl'
  step: 'practiceFeedback' | 'retryPractice' | 'ready' | 'between' | 'paused' | 'practiceInterruption'
  practiceCount: number
  practiceFeedback: 'correct' | 'incorrect' | 'skipped' | 'timed' | null
  answered: number
  total: number
}

export type ReasoningAction = { kind: 'continue' | 'beginFormal' | 'pause' | 'focusLoss' | 'stop' | 'timeout' | 'skip' }
  | { kind: 'answer'; itemId: string; choice: ReasoningChoice }

export function reasoningTaskForUnit(unit: { testType: string; engineVersion: string; scoringVersion: string }): ReasoningTask | undefined {
  if (unit.engineVersion !== '1.0.0' || unit.scoringVersion !== '1.0.0'
    || !Object.prototype.hasOwnProperty.call(reasoningKeys, unit.testType)) return
  return reasoningKeys[unit.testType as keyof typeof reasoningKeys]
}
