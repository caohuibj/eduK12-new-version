import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getMathSupportScaleDraft, scoreMathSupportScale, type MathSupportScaleAnswer } from '../../modules/math-learning-support/scale-materials'

const directory = process.env.MATH_SUPPORT_PRIVATE_BANK_DIRECTORY
type ExpectedStudent = { mean: number | null; n_valid: number; n_scheduled: number; minimum_answered: number; quality: string; response_band: string | null }
type ExpectedAdult = { value: number | null; valid_count: number; total_count: number; minimum_answered: number; quality: string; anchor: string | null }
type StudentCase = { case_id: string; dimension?: string; responses?: MathSupportScaleAnswer['value'][]; expected?: ExpectedStudent & { error?: string } }
type AdultCase = { case_id: string; kind: string; input: MathSupportScaleAnswer['value'][]; expected: ExpectedAdult }

describe.skipIf(!directory)('original locked kit scale fixtures', () => {
  it('matches 17 original student input and dimension score cases', () => {
    const cases = (JSON.parse(readFileSync(join(directory!, '../verification/student_scale_golden.json'), 'utf8')).cases as StudentCase[])
      .filter(row => row.responses && row.dimension && row.expected)
    const short = getMathSupportScaleDraft('math_student_experience_p1_zh_cn', 'P1')
    const longer = getMathSupportScaleDraft('math_student_experience_p2_zh_cn', 'P2')
    expect(cases).toHaveLength(17)
    for (const fixture of cases) {
      const values = fixture.responses!
      const draft = values.length === 4 ? longer : short
      const dimension = draft.dimensions.find(row => row.id === fixture.dimension)!
      const score = () => scoreMathSupportScale(draft, dimension.items.map((itemId, index) => ({ itemId, value: values[index], presented: true })))
      if (fixture.expected!.error) {
        expect(score, fixture.case_id).toThrow()
      } else {
        const row = score().dimensions.find(entry => entry.key === dimension.reportId)!
        expect({ mean: row.value, n_valid: row.valid, n_scheduled: row.planned, minimum_answered: row.minimum,
          quality: row.sourceQuality, response_band: row.responseBand }, fixture.case_id).toEqual(fixture.expected)
      }
    }
  })

  it('matches 13 original adult input and dimension score cases', () => {
    const cases = (JSON.parse(readFileSync(join(directory!, '../verification/adult_golden.json'), 'utf8')).cases as AdultCase[])
      .filter(row => ['dimension_score', 'rejected_score'].includes(row.kind))
    const draft = getMathSupportScaleDraft('math_parent_support_k', 'K')
    expect(cases).toHaveLength(13)
    for (const fixture of cases) {
      const score = () => scoreMathSupportScale(draft, draft.dimensions[0].items.map((itemId, index) =>
        ({ itemId, value: fixture.input[index], presented: true })))
      if (fixture.kind === 'rejected_score') {
        expect(score, fixture.case_id).toThrow()
      } else {
        const row = score().dimensions[0]
        expect({ value: row.value, valid_count: row.valid, total_count: row.planned, minimum_answered: row.minimum,
          quality: row.sourceQuality, anchor: row.responseBand }, fixture.case_id).toEqual(fixture.expected)
      }
    }
  })
})
