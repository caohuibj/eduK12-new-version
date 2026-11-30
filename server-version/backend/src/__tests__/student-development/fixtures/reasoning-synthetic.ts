import type { ReasoningBank } from '../../../modules/student-development/reasoning/materials'

type Matrix = ReasoningBank['G01'][number]
const base = { task: 'G01', band: 'G46', form: 'A', stem: 'Synthetic matrix' } as const
const template: Pick<Matrix, 'key' | 'stimulus' | 'options'> = {
  key: 'A',
  stimulus: { cells: Array.from({ length: 3 }, () => [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]),
    encoding: ['shape', 'count', 'position', 'mark'], ruleCoefficients: Array.from({ length: 4 }, () => [0, 0, 0, 0]) },
  options: [
    { id: 'A', value: [0, 0, 0, 0] }, { id: 'B', value: [0, 1, 0, 0] },
    { id: 'C', value: [0, 0, 1, 0] }, { id: 'D', value: [0, 0, 0, 1] },
  ],
}
template.stimulus.cells[2][2] = null
const id = (stage: Matrix['stage'], i: number) => 'G01-A-G46-' + stage + '-' + i.toString().padStart(3, '0')

export const syntheticReasoningBank: ReasoningBank = {
  G01: [
    ...Array.from({ length: 4 }, (_, i): Matrix => ({
      ...base, ...template, stage: 'PRACTICE', id: id('PRACTICE', i + 1), difficulty: 1,
    })),
    ...Array.from({ length: 36 }, (_, i): Matrix => ({
      ...base, ...template, stage: 'FORMAL', id: id('FORMAL', i + 1), difficulty: i < 12 ? 1 : i < 24 ? 2 : 3,
    })),
  ],
  G02: [],
  G03: [],
}
