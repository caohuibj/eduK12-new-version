import type { SpecialtyBank } from '../../../modules/student-development/specialty/materials'

type MathItem = SpecialtyBank['G05'][number]
type DynamicItem = SpecialtyBank['G04'][number]
const config = { band: 'G46', form: 'A' } as const
const mathMaterial = Array.from({ length: 6 }, (_, index): MathItem => ({
  ...config, task: 'G05', stage: 'FORMAL', difficulty: 1, rubricType: 'synthetic',
  id: 'G05-A-G46-FORMAL-' + String(index + 1).padStart(3, '0'),
  stem: 'Synthetic math prompt', key: { result: 1, rubric: ['a', 'b', 'c', 'd'] },
  stimulus: { answerFormat: 'text', maxChars: 1500 },
}))
const phases = ['PRE', 'DEMO', 'GUIDED', 'NEAR', 'FAR', 'DELAY'] as const
const counts = { PRE: 6, DEMO: 2, GUIDED: 4, NEAR: 6, FAR: 6, DELAY: 6 } as const
const dynamicMaterial = phases.flatMap(phase => Array.from({ length: counts[phase] }, (_, index): DynamicItem => {
  const stage = (phase + '_N') as DynamicItem['stage']
  return { ...config, task: 'G04', domain: 'N', stage, representation: 'clock7',
    id: ['G04', 'A', 'G46', stage, String(index + 1).padStart(3, '0')].join('-'), stem: 'Synthetic number machine',
    stimulus: { domain: 'N', representation: 'clock7', input: phase === 'DELAY' ? [index, 5] : [index, 1],
      examples: [{ input: [0, 0], output: 1 }, { input: [1, 0], output: 3 }], hints: ['one', 'two', 'three'],
      ...(phase === 'FAR' ? { applications: 2 } : {}) }, key: 'A',
    options: [{ id: 'A', value: 1 }, { id: 'B', value: 2 }, { id: 'C', value: 3 }, { id: 'D', value: 4 }] }
}))
export const syntheticSpecialtyBank: SpecialtyBank = { G04: dynamicMaterial, G05: mathMaterial, G06: [], G07: [] }
