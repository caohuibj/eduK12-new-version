import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { compositeFormSectionDefinitionHash, type CompositeSection } from '../../modules/assessment-runtime/form-section-definition'
import { projectWholeV2Template, type CompositePublicationFormSectionSlot } from '../../modules/assessment-runtime/composite-publication-plan'
import { compileStudentDevelopmentDraft, seedStudentDevelopmentForm } from '../../modules/student-development/compile'
import { assertDevelopmentPilotUse } from '../../modules/student-development/admission'
import { listStudentDevelopmentPlans, selectStudentDevelopmentPlan, studentDevelopmentSelection,
  type StudentDevelopmentSelection } from '../../modules/student-development/plans'

const student: StudentDevelopmentSelection = {
  planKey: 'M_D', version: '1.0.0', band: 'G46', subject: 'mathematics', role: 'student',
}
const scope = { ...student, planKey: 'H_A', subject: 'general' } as const
const report = { key: 'synthetic-review', version: '1.0.0', digest: 'a'.repeat(64) }
const identity = { family: 'FORM_SECTION', toolKey: 'stu_learning_diary_v1', contentVersion: '1.0.0',
  reportVersion: '1.0.0', digest: 'b'.repeat(64) } as const
const section: CompositeSection = { id: 'synthetic-section', title: '隔离合成表单', description: null,
  contextSection: false, position: 0, items: [] }
const existingSlot: CompositePublicationFormSectionSlot = {
  slotKey: 'legacy_key', unitType: 'FORM_SECTION', title: section.title, sectionId: section.id, section,
  position: 5, required: false, contextSection: false, definitionHash: compositeFormSectionDefinitionHash(section),
}

function setup() {
  const resolveSlot = vi.fn().mockResolvedValue({ identity, entry: 'SCHOOL', slot: existingSlot })
  const resolveReport = vi.fn().mockResolvedValue(report)
  return {
    selection: student, compositeId: 'isolated-synthetic', form: 'A' as const,
    catalog: { report, slots: { slot_1: { logicalTool: 'stu_learning_diary_v1', identity } } },
    sources: { resolveSlot, resolveReport },
  }
}

describe('student development declarations', () => {
  it('uses the exact 25 declarations from the verified archive and preserves HOLD reasons', () => {
    const sha = createHash('sha256').update(readFileSync(join(__dirname, '../../modules/student-development/protocols.json'))).digest('hex')
    expect(sha).toBe('aae01500339d4a4801d045ed053a7d7ffbd607bd30786916996b71b1cb856a8b')
    const plans = listStudentDevelopmentPlans()
    expect(plans).toHaveLength(25)
    expect(plans.filter(row => row.maturity === 'HOLD').map(row => row.planKey)).toEqual(['H_B', 'H_D'])
    expect(plans.find(row => row.planKey === 'H_B')).toMatchObject({ annualLimit: 1, blockers: expect.arrayContaining(['SDQ_ELECTRONIC_LICENSE_REQUIRED']) })
  })

  it('selects the student and proctor slots independently and rejects wrong scopes', () => {
    const gifted = { ...scope, planKey: 'G_D_MATH' }
    expect(selectStudentDevelopmentPlan(gifted).slots.map(slot => slot.logicalTool)).toEqual(['stu_context_v1'])
    expect(selectStudentDevelopmentPlan({ ...gifted, role: 'school_proctor' }).slots.map(slot => slot.logicalTool)).toEqual(['G05'])
    expect(() => selectStudentDevelopmentPlan({ ...gifted, role: 'teacher' })).toThrow('ROLE_UNSUPPORTED')
    expect(() => selectStudentDevelopmentPlan({ ...gifted, version: '1.1.0' })).toThrow('PLAN_UNAVAILABLE')
    expect(() => selectStudentDevelopmentPlan({ ...gifted, subject: 'physics' })).toThrow('SUBJECT_UNSUPPORTED')
    expect(studentDevelopmentSelection.safeParse({ ...gifted, band: 'G13' }).success).toBe(false)
  })

  it('blocks enrollment, ranking, clinical automation and unauthorized or ownerless starts', () => {
    const plan = selectStudentDevelopmentPlan(scope).plan
    const approvedContext = { entry: 'SCHOOL', use: 'POST_ENROLLMENT_SUPPORT', isolatedApprovedPilot: true,
      supportOwnerVerified: true, professionalReasonVerified: false }
    expect(() => assertDevelopmentPilotUse(plan, approvedContext)).not.toThrow()
    for (const use of ['ADMISSION', 'TRACKING', 'RANKING', 'AUTO_DIAGNOSIS'])
      expect(() => assertDevelopmentPilotUse(plan, { ...approvedContext, use })).toThrow('PILOT_ONLY')
    expect(() => assertDevelopmentPilotUse(plan, { ...approvedContext, entry: 'TRAINING' })).toThrow('PILOT_ONLY')
    expect(() => assertDevelopmentPilotUse(plan, { ...approvedContext, isolatedApprovedPilot: false })).toThrow('PILOT_ONLY')
    expect(() => assertDevelopmentPilotUse(plan, { ...approvedContext, supportOwnerVerified: false })).toThrow('NO_SUPPORT_OWNER')
    expect(() => assertDevelopmentPilotUse(selectStudentDevelopmentPlan({ ...scope, planKey: 'H_B' }).plan, approvedContext))
      .toThrow('PILOT_ONLY')
  })
})

describe('compile exact draft', () => {
  it('freezes all role-local bindings, preserves C/R, and reuses the existing publication and projection', async () => {
    const input = setup()
    const first = await compileStudentDevelopmentDraft(input)
    expect(first.state).toBe('DRAFT_PILOT')
    expect(first.snapshot?.report).toEqual(report)
    expect(first.snapshot?.bindings).toEqual([expect.objectContaining({ slotKey: 'slot_1', identity, form: 'fixed' })])
    expect(Object.isFrozen(first.snapshot?.bindings)).toBe(true)
    const { snapshotHash, ...unsigned } = first.snapshot!
    expect(snapshotHash).toBe(canonicalHash(unsigned))
    expect(projectWholeV2Template(first.publication!).units[0]).toMatchObject({ unitType: 'FORM_SECTION', slotKey: 'slot_1' })
    expect(input.sources.resolveSlot).toHaveBeenCalledWith(input.catalog.slots.slot_1, student, 'fixed')
    expect((await compileStudentDevelopmentDraft(input)).snapshot?.snapshotHash).toBe(snapshotHash)
  })

  it('fails closed if a required slot or report is unbound, or an adapter resolves a different release', async () => {
    const input = setup()
    expect(await compileStudentDevelopmentDraft({ ...input, catalog: { slots: {}, report: null } }))
      .toEqual({ state: 'DRAFT_PILOT', blockers: ['PILOT_ONLY', 'UNBOUND_REPORT', 'UNBOUND_SLOT:stu_learning_diary_v1'] })
    expect(input.sources.resolveSlot).not.toHaveBeenCalled()
    input.sources.resolveSlot.mockResolvedValueOnce({ identity: { ...identity, reportVersion: '1.0.1' }, entry: 'SCHOOL', slot: existingSlot })
    await expect(compileStudentDevelopmentDraft(input)).rejects.toThrow('REFERENCE_MISMATCH')
    input.sources.resolveReport.mockResolvedValueOnce({ ...report, digest: 'f'.repeat(64) })
    await expect(compileStudentDevelopmentDraft(input)).rejects.toThrow('REFERENCE_MISMATCH')
    const held = await compileStudentDevelopmentDraft({ ...input, selection: { ...scope, planKey: 'H_B' } })
    expect(held).toMatchObject({ state: 'HOLD' })
    expect(held).not.toHaveProperty('publication')
  })

  it('follows the frozen unsigned SHA-256 counterbalance split', () => {
    expect(seedStudentDevelopmentForm({ assignmentOpaqueId: 'opaque-123', planKey: 'G_A', version: '1.0.0', counterbalanceSalt: 'synthetic' }))
      .toEqual({ form: 'A', methodOrder: 0 })
  })
})
