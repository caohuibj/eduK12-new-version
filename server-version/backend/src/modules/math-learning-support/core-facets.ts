import type { MathCoreTask } from './core-materials'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'

const labels: Record<string, string> = {
  relation: '数量关系', model: '数学建模', representation: '表征转换', pattern: '规律',
  reason: '推理', number: '数与运算', logic: '逻辑关系', geometry: '图形与空间',
  quantity: '数量', mapping: '一一对应', rational: '分数关系', evidence: '判断依据',
  algebra: '代数关系', function: '函数关系',
}
export const coreFacetPositions = Array.from({ length: 8 }, (_, index) => index)
export const coreFacetValidKey = (index: number) => 'facet' + index + 'Valid'
export const coreFacetCorrectKey = (index: number) => 'facet' + index + 'Correct'

export function describeMathCoreFacets(task: MathCoreTask) {
  const facets = [...new Set(task.items.map(item => item.facet))]
  return facets.map((facet, index) => {
    const label = labels[facet]
    if (!label) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    const practice = task.practice.find(item => item.facet === facet)
    return {
      facet, label, validKey: coreFacetValidKey(index), correctKey: coreFacetCorrectKey(index),
      planned: task.items.filter(item => item.facet === facet).length,
      practice: practice ? { prompt: practice.prompt, description: practice.stimulus_alt ?? null } : null,
    }
  })
}

export function readMathCoreFacetCounts(task: MathCoreTask, metrics: Record<string, unknown>) {
  return describeMathCoreFacets(task).flatMap(facet => {
    const valid = metrics[facet.validKey]
    const correct = metrics[facet.correctKey]
    // Earlier FINALs have only the overall core summary.
    if (valid === undefined && correct === undefined) return []
    if (typeof valid !== 'number' || typeof correct !== 'number' || !Number.isSafeInteger(valid) || !Number.isSafeInteger(correct)
      || valid < 0 || valid > facet.planned || correct < 0 || correct > valid)
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    return [{ ...facet, valid, correct }]
  })
}
