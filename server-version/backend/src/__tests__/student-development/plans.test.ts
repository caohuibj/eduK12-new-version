import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { compositeFormSectionDefinitionHash, type CompositeSection } from '../../modules/assessment-runtime/form-section-definition'
import { projectWholeV2Template, type CompositePublicationFormSectionSlot, type CompositePublicationCognitiveSlot } from '../../modules/assessment-runtime/composite-publication-plan'
import { compileStudentDevelopmentDraft, seedStudentDevelopmentForm } from '../../modules/student-development/compile'
import { compileCognitiveRuntime } from '../../modules/assessment-runtime/compiler'
import { getCognitiveRegistryEntry } from '../../modules/cognitive/cognitive.registry'
import { freezeAssignmentProfile, readFrozenReport } from '../../modules/cognitive/profile-freeze'
import { getCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { createSessionConfigSnapshot } from '../../modules/cognitive/v2/session-snapshot'
import { learningConfig } from '../../modules/student-development/learning/binding'
import { learningConfigVersion, learningIdentities, learningReportVersion, learningVersion, type LearningConfig } from '../../modules/student-development/learning/identity'
import type { LearningTask } from '../../modules/student-development/learning/materials'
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


function learningSource(task: LearningTask, config: LearningConfig) {
  const { testType, name } = learningIdentities[task]
  const version = learningConfigVersion(config.band, config.form)
  const definition = getCognitiveV2TaskDefinition(testType, learningVersion, learningVersion)!
  const runtime = compileCognitiveRuntime({ definition, instrumentVersion: learningVersion })
  const sessionSnapshot = createSessionConfigSnapshot({ definition, config, configVersion: version,
    runtime: { runtimeGeneration: 'UNIFIED_V1', compiledRuntime: runtime } })
  const assignment = freezeAssignmentProfile({ entry: getCognitiveRegistryEntry(testType, learningVersion, learningVersion)!,
    baseConfig: config, profile: 'standard' })
  const slot: CompositePublicationCognitiveSlot = {
    slotKey: 'slot_2', position: 1, required: true, unitType: 'COGNITIVE', title: name, itemId: testType,
    testType, sessionSnapshot, profile: 'standard', resolvedConfigHash: assignment.resolvedConfigHash,
    compiledRuntime: runtime, definitionHash: canonicalHash(sessionSnapshot),
    frozenReport: readFrozenReport(assignment.resolvedReportSnapshotEncrypted),
  }
  const binding = { family: 'COGNITIVE' as const, testType, configVersion: version, engineVersion: learningVersion,
    scoringVersion: learningVersion, profile: 'standard' as const, reportVersion: learningReportVersion, digest: slot.definitionHash }
  return { identity: binding, slot, entry: 'SCHOOL' as const }
}

function compileLearning(task: LearningTask, form: 'A' | 'B', source: ReturnType<typeof learningSource>) {
  const context = { ...identity, toolKey: 'stu_context_v1' }
  return compileStudentDevelopmentDraft({
    selection: { ...scope, planKey: 'M_C_' + task, band: 'G79' }, compositeId: 'synthetic-learning', form,
    catalog: { report, slots: {
      slot_1: { logicalTool: context.toolKey, identity: context },
      slot_2: { logicalTool: task, identity: source.identity },
    } },
    sources: { resolveReport: async () => report, resolveSlot: async binding => binding.logicalTool === context.toolKey
      ? { identity: context, slot: existingSlot, entry: 'SCHOOL' } : source },
  })
}

describe('freeze exact learning task assignments', () => {
  beforeAll(() => vi.stubEnv('DATA_ENCRYPTION_KEY', '83'.repeat(32)))
  afterAll(() => vi.unstubAllEnvs())

  const tasks = ['M01', 'M02', 'M03', 'M04'] as const
  it.each(tasks)('%s accepts the assigned form and rejects the other form, band or task', async task => {
    for (const form of ['A', 'B'] as const) {
      const source = learningSource(task, learningConfig(task, 'G79', form))
      const result = await compileLearning(task, form, source)
      expect(result.snapshot?.bindings[1]).toMatchObject({ logicalTool: task, form })
      expect(result.publication?.slots[1]).toMatchObject({ sessionSnapshot: { config: { band: 'G79', form } } })
      await expect(compileLearning(task, form === 'A' ? 'B' : 'A', source)).rejects.toThrow('REFERENCE_MISMATCH')
    }
    const otherTask = tasks[(tasks.indexOf(task) + 1) % tasks.length]
    await expect(compileLearning(task, 'A', learningSource(otherTask, learningConfig(otherTask, 'G79', 'A'))))
      .rejects.toThrow('REFERENCE_MISMATCH')
    await expect(compileLearning(task, 'A', learningSource(task, learningConfig(task, 'G46', 'A'))))
      .rejects.toThrow('REFERENCE_MISMATCH')
  })

  it('rejects changed material, M04 feedback policy, parameter version, profile and frozen report', async () => {
    const config = learningConfig('M04', 'G79', 'A')
    const current = learningSource('M04', config)
    const version = '1.0.1-g79.a'
    const invalid = [
      learningSource('M04', { ...config, materialDigest: '1'.repeat(64) }),
      learningSource('M04', { ...config, feedbackPolicyHash: '2'.repeat(64) }),
      { ...current, identity: { ...current.identity, configVersion: version },
        slot: { ...current.slot, sessionSnapshot: { ...current.slot.sessionSnapshot, configVersion: version } } },
      { ...current, slot: { ...current.slot, profile: 'research' as const } },
      { ...current, slot: { ...current.slot, frozenReport: null } },
      { ...current, slot: { ...current.slot, frozenReport: { ...current.slot.frozenReport!, reportDefinitionVersion: '3.1.0' } } },
      { ...current, slot: { ...current.slot, frozenReport: learningSource('M03', learningConfig('M03', 'G79', 'A')).slot.frozenReport } },
    ]
    for (const source of invalid) await expect(compileLearning('M04', 'A', source)).rejects.toThrow('REFERENCE_MISMATCH')
  })
})
