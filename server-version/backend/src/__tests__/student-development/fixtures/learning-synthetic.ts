import type { ArithmeticItem, AssociationItem, OptionId, PrivateLearningMaterials } from '../../../modules/student-development/learning/materials'
import type { ArithmeticPlan } from '../../../modules/student-development/learning/protocol'

export const scope = { band: 'G79', form: 'A', seed: 'isolated-production-scorer-test' } as const
const optionIds: OptionId[] = ['A', 'B', 'C', 'D']
const makeArithmetic = (task: 'M01' | 'M02'): ArithmeticItem[] =>
  ([1, 2, 3] as const).flatMap(difficulty => {
    const stages = [['PRACTICE', 4], ['CALIBRATE', 8], ['TASK', 48]] as const
    return stages.flatMap(([stage, total]) => Array.from({ length: total }, (_, i) => ({
      band: scope.band, form: scope.form, task, stage, difficulty, stimulus: { difficulty },
      id: `${task}-${scope.form}-${scope.band}-${stage}-${100 * difficulty + i + 1}`,
      stem: '合成演算', options: optionIds.map((id, index) => ({ id, value: index + 1 })), key: 'A',
    })))
  })
const makeAssociation = (task: 'M03' | 'M04'): AssociationItem[] => Array.from({ length: 32 }, (_, listIndex) => ({
  band: scope.band, form: scope.form, task, listIndex, stage: listIndex < 4 ? 'PRACTICE' : 'FORMAL',
  id: `${task}-${scope.form}-${scope.band}-${listIndex}`, stem: '',
  stimulus: { cue: 'C' + listIndex, studyTarget: '合成词' + listIndex },
  options: optionIds.map(id => ({ id, value: id === 'A' ? '合成词' + listIndex : '干扰词' + id })),
  key: 'A',
}))
export const bank: PrivateLearningMaterials = {
  M01: makeArithmetic('M01'), M02: makeArithmetic('M02'), M03: makeAssociation('M03'), M04: makeAssociation('M04'),
}
export const response = (itemId: string, correct = true) => ({ itemId, option: correct ? 'A' as const : 'B' as const })
export const calibrate = (plan: ArithmeticPlan, correctByLevel: number[]) =>
  plan.calibration.map((itemId, i) => response(itemId, Math.floor(i / 3) < correctByLevel[i % 3]))
