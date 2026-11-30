import { describe, expect, it } from 'vitest'
import { scoreStudentDevelopmentScale, studentDevelopmentScaleDraft } from '../../modules/student-development/scale-materials'
import { normalizeStudentDevelopmentForm, previewStudentDevelopmentContact,
  studentDevelopmentFormDraft } from '../../modules/student-development/form-materials'
import { listStudentDevelopmentPlans, selectStudentDevelopmentPlan, type StudentDevelopmentSelection } from '../../modules/student-development/plans'

const base = { version: '1.0.0', band: 'G79', role: 'student', subject: 'general' } as const
const math = { ...base, planKey: 'M_A', subject: 'mathematics' } as const
const scaleKey = 'stu_motive_reasons_v1'
const formScope = { ...base, planKey: 'M_D', subject: 'mathematics' } as const

describe('verified student-development draft materials', () => {
  it('resolves all 12 scales, 192 items and 6 forms in exact plan scopes', () => {
    const scales = new Map<string, number>()
    const forms = new Set<string>()
    for (const plan of listStudentDevelopmentPlans()) {
      for (const role of plan.roles) {
        const scope: StudentDevelopmentSelection = {
          planKey: plan.planKey, version: plan.version, band: plan.band[0], subject: plan.subjects[0], role,
        }
        for (const slot of selectStudentDevelopmentPlan(scope).slots) {
          if (slot.family === 'SCALE') {
            const draft = studentDevelopmentScaleDraft(slot.logicalTool, scope)
            scales.set(slot.logicalTool, draft.content.items.length)
            expect(draft.releaseState).toBe('HOLD')
          } else if (slot.family === 'FORM_SECTION') {
            const draft = studentDevelopmentFormDraft(slot.logicalTool, scope)
            forms.add(slot.logicalTool)
            expect(draft.provenance.dataCeiling.audiences).toEqual({})
            expect(draft.releaseState).toBe('HOLD')
          }
        }
      }
    }
    expect(scales.size).toBe(12)
    expect([...scales.values()].reduce((sum, value) => sum + value, 0)).toBe(192)
    expect(forms.size).toBe(6)
  })

  it('matches the scale_missing and scale_insufficient goldens without imputing or suppressing other dimensions', () => {
    const draft = studentDevelopmentScaleDraft(scaleKey, math)
    const keys = draft.content.scoring.scores[0].source
    if (keys.type !== 'items') throw new Error('expected independent items')
    const [one, two, three, four] = keys.items.map(item => item.itemCode)
    const completeOther = draft.content.items.filter(item => ![one, two, three, four].includes(item.itemCode))
    const answers = Object.fromEntries(completeOther.map(item => [item.itemCode, 4]))
    const partial = scoreStudentDevelopmentScale(draft, { ...answers, [one]: 5, [two]: 4, [three]: 3, [four]: null })
    expect(partial.dimensions[0]).toMatchObject({ planned: 4, answered: 3, numerator: 12, value: 4, prorated: false })
    expect(partial.quality.status).toBe('limited')
    const insufficient = scoreStudentDevelopmentScale(draft, { ...answers, [one]: 5, [two]: 4, [three]: null, [four]: null })
    expect(insufficient.dimensions[0]).toMatchObject({ planned: 4, answered: 2, numerator: 9, value: null, action: null })
    expect(insufficient.quality.status).toBe('limited')
    expect(insufficient.dimensions.slice(1).every(dimension => dimension.value === 4)).toBe(true)
    expect(scoreStudentDevelopmentScale(draft, {}).quality.status).toBe('invalid')
    expect(() => scoreStudentDevelopmentScale(draft, { [one]: 0 })).toThrow()
    expect(() => scoreStudentDevelopmentScale(draft, { [one]: 6 })).toThrow()
    expect(() => scoreStudentDevelopmentScale(draft, { wrong_version: null })).toThrow('REFERENCE_MISMATCH')
  })

  it('matches the independent reverse-scoring golden without changing frozen items', () => {
    const draft = studentDevelopmentScaleDraft(scaleKey, math)
    const changed = structuredClone(draft)
    const first = changed.content.scoring.scores[0].source
    if (first.type !== 'items') throw new Error('expected independent items')
    const ids = first.items.map(item => item.itemCode)
    changed.content.scoring.itemRules.find(item => item.itemCode === ids[0])!.transform = { type: 'reverse' }
    const result = scoreStudentDevelopmentScale(changed, Object.fromEntries([1, 5, 3, 2].map((answer, i) => [ids[i], answer])))
    expect(result.dimensions[0]).toMatchObject({ value: 3.75, answered: 4, numerator: 15 })
    expect(draft.content.scoring.itemRules.every(rule => rule.transform.type === 'identity')).toBe(true)
  })

  it('holds role mismatches and existing third-party tools separately', () => {
    expect(() => studentDevelopmentScaleDraft('srq_a32_zh_cn_research', math)).toThrow('REFERENCE_MISMATCH')
    expect(() => studentDevelopmentScaleDraft('who5', { ...base, planKey: 'H_A' })).toThrow('REFERENCE_MISMATCH')
    expect(() => studentDevelopmentScaleDraft('stu_gifted_observe_p_v1', { ...base, planKey: 'G_E_T', role: 'teacher' }))
      .toThrow('REFERENCE_MISMATCH')
    expect(() => studentDevelopmentFormDraft('stu_review_record_v1', formScope)).toThrow('REFERENCE_MISMATCH')
  })

  it('uses the shared Form validator and freezes displayed options and linked resources separately from C/R', () => {
    const draft = studentDevelopmentFormDraft('stu_learning_diary_v1', formScope)
    expect(normalizeStudentDevelopmentForm(draft, { subject: 'option_1', planned_minutes: 0, actual_minutes: 180 }).answersByField)
      .toMatchObject({ subject: 'mathematics', plannedMinutes: 0, actualMinutes: 180, activity: null })
    expect(() => normalizeStudentDevelopmentForm(draft, { planned_minutes: 181 })).toThrow()
    expect(() => normalizeStudentDevelopmentForm(draft, { planned_minutes: 1.5 })).toThrow()
    expect(() => normalizeStudentDevelopmentForm(draft, { activity: '文'.repeat(121) })).toThrow()
    const scope = { ...base, planKey: 'G_E_T', role: 'teacher' } as const
    const first = studentDevelopmentFormDraft('stu_evidence_v1', scope, { artifactRef: [{ id: 'asset-local-1', label: '合成作品' }] })
    const second = studentDevelopmentFormDraft('stu_evidence_v1', scope, { artifactRef: [{ id: 'asset-local-2', label: '合成作品' }] })
    expect(first.identity).toEqual(second.identity)
    expect(first.definitionHash).not.toEqual(second.definitionHash)
    expect(normalizeStudentDevelopmentForm(first, { artifact_ref: 'option_1' }).answersByField.artifactRef).toBe('asset-local-1')
    expect(() => normalizeStudentDevelopmentForm(first, { artifact_ref: 'asset-local-2' })).toThrow()
  })

  it('requires a deliberate contact choice and allows rehearsals only with synthetic records', () => {
    const draft = studentDevelopmentFormDraft('stu_support_request_v1', { ...base, planKey: 'H_A' })
    expect(previewStudentDevelopmentContact(draft, { impact_daily: 'option_4' }, true).explicitContactRequested).toBe(false)
    expect(previewStudentDevelopmentContact(draft, { contact_preference: 'option_1' }, true).explicitContactRequested).toBe(true)
    expect(() => previewStudentDevelopmentContact(draft, { contact_preference: 'option_1' }, false)).toThrow('PILOT_ONLY')
  })
})
