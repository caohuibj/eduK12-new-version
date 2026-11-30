import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { listStudentDevelopmentPlans, selectStudentDevelopmentPlan, studentDevelopmentManifestHash } from '../../modules/student-development/plans'
import { compileRehearsalPublication } from '../../modules/student-development/rehearsal-materials'
import { developmentReportIdentity } from '../../modules/student-development/reports/report-content'

const catalog = listStudentDevelopmentPlans()

describe('three-scenario rehearsal materialization', () => {
  beforeAll(() => vi.stubEnv('DATA_ENCRYPTION_KEY', '83'.repeat(32)))
  afterAll(() => vi.unstubAllEnvs())

  it.each(catalog.filter(plan => plan.maturity === 'DRAFT_PILOT'))('binds every supported scope and form for $planKey', async plan => {
    for (const band of plan.band) for (const role of plan.roles) for (const subject of plan.subjects) {
      const selection = { planKey: plan.planKey, version: plan.version, band, role, subject }
      const expected = selectStudentDevelopmentPlan(selection).slots
      for (const form of ['A', 'B'] as const) {
        const publication = await compileRehearsalPublication(selection, 'isolated-catalog-check', form)
        expect(publication.studentDevelopment).toEqual({ ...selection, declarationHash: studentDevelopmentManifestHash })
        expect(publication.studentDevelopmentReport).toEqual(developmentReportIdentity)
        expect(publication.slots.map(slot => [slot.slotKey, slot.unitType, slot.required]))
          .toEqual(expected.map(row => [row.slotKey, row.family, row.requiredForReport]))
        for (const [index, slot] of publication.slots.entries()) {
          if (slot.unitType === 'COGNITIVE') {
            expect(slot.sessionSnapshot.config).toMatchObject({ band, form })
            expect(slot.frozenReport?.profile).toBe(expected[index].mode)
          } else if (slot.unitType === 'SCALE') {
            expect(slot.instrumentKey).toBe(expected[index].logicalTool)
            expect(slot.definitionHash).toBe(slot.compiledRuntime.sourceDefinitionHash)
          } else if (slot.unitType === 'FORM_SECTION') {
            expect(slot.sectionId).toBe(slot.section.id)
            expect(slot.section.items.length).toBeGreaterThan(0)
          }
        }
      }
    }
  })

  it.each(['H_B', 'H_D', 'G_D_LANG'])('withholds a publication for %s', async planKey => {
    const selection = { planKey, version: '1.0.0', band: 'G79', subject: 'general', role: 'student' } as const
    await expect(compileRehearsalPublication(selection, 'isolated-catalog-check', 'A'))
      .rejects.toMatchObject({ code: planKey === 'G_D_LANG' ? 'PLAN_UNAVAILABLE' : 'PILOT_ONLY' })
  })
})
