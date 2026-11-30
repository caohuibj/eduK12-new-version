import { describe, expect, it } from 'vitest'
import { getMathSupportScaleDraft, scoreMathSupportScale, mathSupportFrozenScale } from '../../modules/math-learning-support/scale-materials'
import { mathSupportMissingResponseValue, numericalMathSupportScaleAnswers } from '../../modules/math-learning-support/scale-responses'
import { listMathSupportProfiles } from '../../modules/math-learning-support/catalog'
import { planMathSupportSlots } from '../../modules/math-learning-support/compile'

describe('original math support scale scoring', () => {
  it('matches all 36 original instruments to their roles and releases', () => {
    const ids = new Set<string>()
    for (const profile of listMathSupportProfiles()) {
      const plan = planMathSupportSlots(profile.band, {
        protocolKey: profile.protocolKey, form: profile.form, knowledgeStates: {},
        accommodations: { neutralReadAloud: false, inputMode: 'SELF' },
        explicitAlternative: profile.band === 'J' || profile.band === 'H' ? 'FULL_ORIGINAL_EXPERIENCE' : undefined,
      })
      for (const slots of Object.values(plan.roles)) {
        for (const { tool, materialBand } of slots) {
          if (tool.kind !== 'SCALE' || tool.origin !== 'NEW') continue
          const draft = getMathSupportScaleDraft(tool.id, materialBand)
          ids.add(tool.id)
          expect(draft.definition.items).toHaveLength(tool.itemCount!)
          expect(draft.definition.scoring.scores.every(score => score.type === 'dimension')).toBe(true)
        }
      }
      if (profile.band === 'J' || profile.band === 'H') {
        const originalPlan = planMathSupportSlots(profile.band, {
          protocolKey: profile.protocolKey, form: profile.form, knowledgeStates: {},
          accommodations: { neutralReadAloud: false, inputMode: 'SELF' },
        })
        for (const { tool, materialBand } of originalPlan.roles.STUDENT) {
          if (tool.kind !== 'SCALE' || tool.origin !== 'NEW') continue
          expect(getMathSupportScaleDraft(tool.id, materialBand).identity.scoringVersion).toBe('1.0.0')
          ids.add(tool.id)
        }
      }
    }
    expect(ids.size).toBe(36)
  })

  it('preserves zero and student transport and marks only helped items non-independent', () => {
    const draft = getMathSupportScaleDraft('math_student_experience_p1_zh_cn', 'P1')
    const items = draft.dimensions.find(dimension => dimension.id === 'interest')!.items
    const first = scoreMathSupportScale(draft, items.map(itemId => ({ itemId, value: '0', presented: true })))
    expect(first.dimensions[0]).toMatchObject({ value: 0, valid: 3, planned: 3, quality: 'complete', sourceQuality: 'complete', responseBand: 'less_endorsement' })
    expect(first.rows[0]).toMatchObject({ rawValue: 0, rawTransportValue: '0', scoringValue: 0, missingReason: null })
    const second = scoreMathSupportScale(draft, items.map((itemId, index) => ({ itemId, value: 2, presented: true, contentHelp: index === 0 })))
    expect(second.quality).toBe('limited')
    expect(second.dimensions[0]).toMatchObject({ value: null, valid: 2, planned: 3, quality: 'unavailable', sourceQuality: 'insufficient' })
    expect(second.rows[0]).toMatchObject({ rawValue: 2, scoringValue: null, sourceMissingReason: 'content_help', missingReason: 'NON_INDEPENDENT' })
    expect(second.rows.find(row => !row.presented)).toMatchObject({ rawValue: null, sourceMissingReason: 'not_reached', missingReason: 'NOT_REACHED' })
    expect(scoreMathSupportScale(draft, []).quality).toBe('invalid')
    expect(() => scoreMathSupportScale(draft, [{ itemId: items[0], presented: true, value: ' 0' }])).toThrow()
    expect(() => scoreMathSupportScale(draft, [{ itemId: items[0], presented: true, value: null, missingReason: 'not_taught' }])).toThrow()
  })

  it('keeps adult missing reasons outside the denominator and gates exact boundaries', () => {
    const draft = getMathSupportScaleDraft('math_parent_support_k', 'K')
    const items = draft.dimensions[0].items
    const respond = (value: number) => scoreMathSupportScale(draft, items.map((itemId, index) => index < 3
      ? { itemId, value, presented: true }
      : { itemId, value: null, missingReason: 'CANNOT_OBSERVE', presented: true }))
    expect(respond(1).dimensions[0]).toMatchObject({ value: 1, valid: 3, planned: 4,
      quality: 'limited', sourceQuality: 'AVAILABLE_WITH_MISSING', responseBand: 'MIDDLE_REPORTED_FREQUENCY' })
    expect(respond(2).dimensions[0]).toMatchObject({ value: 2, responseBand: 'HIGH_REPORTED_FREQUENCY' })
    expect(respond(2).rows[3]).toMatchObject({ rawValue: null, sourceMissingReason: 'CANNOT_OBSERVE', missingReason: 'NOT_OBSERVED' })
    expect(() => scoreMathSupportScale(draft, [{ itemId: items[0], presented: true, value: '1' }])).toThrow()
    expect(() => scoreMathSupportScale(draft, [
      { itemId: items[0], presented: true, value: 1 }, { itemId: items[0], presented: true, value: 0 },
    ])).toThrow()
  })
  it('interprets only source-bound non-response options in native submission', () => {
    const adult = getMathSupportScaleDraft('math_parent_support_k', 'K')
    const itemCode = adult.items[0].id
    const frozen = mathSupportFrozenScale(adult)
    expect(numericalMathSupportScaleAnswers(frozen, [{ itemCode, responseValue: mathSupportMissingResponseValue('CANNOT_OBSERVE') }])).toEqual([])
    expect(() => numericalMathSupportScaleAnswers(frozen, [{ itemCode, responseValue: '0' }])).toThrow()
    expect(() => numericalMathSupportScaleAnswers(frozen, [{ itemCode, responseValue: mathSupportMissingResponseValue('not_taught') }])).toThrow()
    const student = getMathSupportScaleDraft('math_student_experience_p1_zh_cn', 'P1')
    expect(numericalMathSupportScaleAnswers(mathSupportFrozenScale(student), [{ itemCode: student.items[0].id, responseValue: '0' }]))
      .toEqual([{ itemCode: student.items[0].id, responseValue: 0 }])
  })

})
