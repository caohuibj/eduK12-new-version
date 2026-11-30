const taskKeys = {
  stu_challenge_choice: 'M01',
  stu_motive_reengage: 'M02',
  stu_learning_judgment: 'M03',
  stu_study_allocation: 'M04',
} as const
export type LearningTask = typeof taskKeys[keyof typeof taskKeys]

export function learningTaskForUnit(unit: { testType: string; engineVersion: string; scoringVersion: string }): LearningTask | undefined {
  if (unit.engineVersion !== '1.0.0' || unit.scoringVersion !== '1.0.0' || !Object.prototype.hasOwnProperty.call(taskKeys, unit.testType)) return undefined
  return taskKeys[unit.testType as keyof typeof taskKeys]
}

export const learningTestType = (task: LearningTask) => Object.entries(taskKeys).find(([, value]) => value === task)![0]
