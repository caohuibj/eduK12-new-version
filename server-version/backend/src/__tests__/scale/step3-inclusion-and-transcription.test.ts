import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadDeclaredScaleAssets } from '../../modules/scale/declarative/load'
import { getScaleInstrumentSource } from '../../modules/scale/onboarding/instrument-registry'
import { evaluateInstrumentEligibility } from '../../modules/scale/policy/eligibility'
import { scoreScale } from '../../modules/scale/scale-scoring'

const instruments = resolve(__dirname, '../../modules/scale/instruments')
const version = '1.0.0'
const piqKey = 'piq12_teacher_zh_cn_research'
const paper = [
  { key: 'ssis_rs2008_teacher_social_skills_zh_cn_paper_scores', role: 'TEACHER',
    age: [36, 71], count: 8, totalKey: 'social_skills_total', total: 65, firstDomain: 13, min: 0, max: 138 },
  { key: 'cshq_ch_r2025_caregiver_zh_cn_paper_scores', role: 'PARENT',
    age: [36, 155], count: 9, totalKey: 'sleep_total', total: 44, firstDomain: 8, min: 30, max: 90 },
] as const

function registered(key: string) {
  const native = getScaleInstrumentSource(key, version)
  if (!native?.executable || !native.applicability) throw new Error(`Missing registered form ${key}`)
  return { definition: native.executable.definition, applicability: native.applicability, status: native.executable.releaseStatus }
}

function trial(key: string) {
  const { candidates, releases } = loadDeclaredScaleAssets(instruments, [key])
  expect(releases).toEqual([])
  expect(candidates).toHaveLength(1)
  expect(candidates[0].parts.PARAMETERS.version).toBe('none-v1')
  expect(candidates[0].definition.referencePolicy).toEqual({ type: 'none' })
  return candidates[0]
}

describe('third-batch PIQ exact teacher scoring and controlled paper transcription', () => {
  it('scores PIQ only with all 12 responses, using each reversed item in its own dimension', () => {
    const { definition, applicability, status } = registered(piqKey)
    const responses = [1, 2, 3, 2, 1, 2, 4, 3, 4, 2, 3, 1]
    const answers = definition.items.map(({ itemCode }, index) => ({ itemCode, responseValue: String(responses[index]) }))
    expect(status).toBe('DRAFT')
    expect(definition.items).toHaveLength(12)
    expect(definition.scoring.itemRules.filter(item => item.transform.type === 'reverse').map(item => item.itemCode))
      .toEqual(['PIQ-T04', 'PIQ-T08', 'PIQ-T12'])
    const full = scoreScale(definition, answers)
    expect(full.scores.map(score => score.value)).toEqual([10, 8, 13])
    expect(full.quality.status).toBe('interpretable')
    const partial = scoreScale(definition, answers.slice(0, -1))
    expect(partial.scores.map(score => score.value)).toEqual([null, null, null])
    expect(partial.quality.status).toBe('invalid')
    expect(evaluateInstrumentEligibility(applicability, {
      respondentType: 'TEACHER', subject: { gradeLevel: '3' }, availableContextKeys: [],
    }).outcome).toBe('ELIGIBLE')
    expect(evaluateInstrumentEligibility(applicability, {
      respondentType: 'TEACHER', subject: { gradeLevel: '7' }, availableContextKeys: [],
    }).outcome).toBe('INELIGIBLE')
    expect(trial(piqKey).effectiveDisclosure?.audiences.subject?.numericScores).toBe(false)
  })

  it.each(paper)('preserves recorded values, absent fields and disclosure for $key', ({ key, role, age, count, totalKey, total, firstDomain, min, max }) => {
    const { definition, applicability, status } = registered(key)
    const [totalField, firstDomainField] = definition.items
    const partial = scoreScale(definition, [{ itemCode: firstDomainField.itemCode, responseValue: String(firstDomain) }])
    expect(status).toBe('DRAFT')
    expect(definition.items).toHaveLength(count)
    expect(definition.items.every(item => item.itemCode.startsWith('PAPER_') && !item.required)).toBe(true)
    expect(partial.scores[0]).toMatchObject({ key: totalKey, value: null, range: { min, max } })
    expect(partial.scores[1].value).toBe(firstDomain)
    const asRecorded = scoreScale(definition, [
      { itemCode: totalField.itemCode, responseValue: String(total) },
      { itemCode: firstDomainField.itemCode, responseValue: String(firstDomain) },
    ])
    expect(asRecorded.scores[0].value).toBe(total)
    expect(() => scoreScale(definition, [{ itemCode: totalField.itemCode, responseValue: String(max + 1) }])).toThrow()
    for (const months of [age[0] - 1, ...age, age[1] + 1]) {
      const decision = evaluateInstrumentEligibility(applicability, {
        respondentType: role, subject: { ageMonths: months }, availableContextKeys: [],
      })
      expect(decision.outcome).toBe(months >= age[0] && months <= age[1] ? 'ELIGIBLE' : 'INELIGIBLE')
    }
    const declared = trial(key)
    const permissions = declared.effectiveDisclosure?.audiences
    expect(permissions?.researcher.numericScores).toBe(true)
    for (const audience of [permissions?.respondent, permissions?.subject, permissions?.teacher]) {
      expect(audience?.numericScores).toBe(false)
      expect(audience?.artwork).toBe(false)
    }
  })
})
