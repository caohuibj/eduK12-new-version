import { describe, expect, it } from 'vitest'
import { getMathSupportExposure, listMathSupportProfiles, mathSupportBandForGrade } from '../../modules/math-learning-support/catalog'
import { assignMathSupportForm, freezeMathSupportSelection, planMathSupportSlots } from '../../modules/math-learning-support/compile'
import { classReportQuerySchema, episodeReportQuerySchema, type CompileRequest } from '../../modules/math-learning-support/contracts'

const profile = (band: string, form: 'A' | 'B' = 'A') => listMathSupportProfiles().find(p => p.band === band && p.form === form)!
const readiness = (ids: string[]): CompileRequest['knowledgeStates'] => Object.fromEntries(ids.map(id => [
  getMathSupportExposure(id)?.confirmationKey ?? id, 'TAUGHT',
]))
const selection = (band: string, form: 'A' | 'B' = 'A'): CompileRequest => {
  const p = profile(band, form)
  return { protocolKey: p.protocolKey, form, accommodations: { neutralReadAloud: false, inputMode: 'SELF' },
    knowledgeStates: readiness(p.studentSegments.flat().filter(id => getMathSupportExposure(id))) }
}
const period = { id: 'period-1', schoolId: 'school-1', label: '春季观察周期', startsOn: '2027-02-01', endsOn: '2027-04-30' }
const policy = { id: 'policy-1', schoolId: 'school-1', label: '学校内部试测', version: 1, retentionDays: 45, active: true,
  notice: '由学校负责本次学习支持记录。' }

describe('math support application contract', () => {
  it('uses the frozen default segment order for all twelve age/form profiles and keeps roles separate', () => {
    expect(listMathSupportProfiles()).toHaveLength(12)
    for (const p of listMathSupportProfiles()) {
      const plan = planMathSupportSlots(p.band, selection(p.band, p.form))
      expect(plan.roles.STUDENT.map(slot => slot.tool.id)).toEqual([p.contextForm, ...p.studentSegments.flat(), p.endForm])
      expect(plan.roles.STUDENT.every(slot => slot.state === 'READY_TO_RESOLVE')).toBe(true)
      expect(plan.roles.PARENT[0].tool.id).toBe(p.parent.contextForm)
      expect(plan.roles.TEACHER_CLASS[1].tool.id).toBe(p.teacherClass.tools[0])
      expect(plan.roles.TEACHER_OBSERVER[1].tool.id).toBe(p.teacherObserver.tools[0])
    }
    expect(mathSupportBandForGrade('PRESCHOOL')).toBe('K')
    expect(mathSupportBandForGrade(9)).toBe('J')
    expect(mathSupportBandForGrade(0)).toBeNull()
    expect(planMathSupportSlots('K', selection('K')).roles.STUDENT.some(slot => slot.tool.kind === 'SCALE')).toBe(false)
  })
  it('records the default slot as not administered until there is an applicable, explicitly chosen replacement', () => {
    const input = selection('P3')
    const primary = getMathSupportExposure('existing_fractionrelations')!.confirmationKey
    delete input.knowledgeStates[primary]
    const omitted = planMathSupportSlots('P3', input)
    expect(omitted.coverageIncomplete).toBe(true)
    expect(omitted.roles.STUDENT.find(slot => slot.tool.id === 'existing_fractionrelations')).toMatchObject({
      state: 'NOT_ADMINISTERED', reason: 'PREREQUISITE_NOT_CONFIRMED', materialBand: 'P3',
    })
    const override = { ...input, materialBandOverride: 'P2' as const, overrideReason: '尚未学习分数的比较与等值' }
    const noLower = planMathSupportSlots('P3', override)
    expect(noLower.roles.STUDENT.some(slot => slot.materialBand === 'P2')).toBe(false)
    const lower = planMathSupportSlots('P3', {
      ...override, knowledgeStates: { ...input.knowledgeStates, ...readiness(['ml_number_relations_p2_a']) },
    })
    expect(lower.roles.STUDENT.find(slot => slot.materialBand === 'P2')).toMatchObject({
      state: 'READY_TO_RESOLVE', tool: { id: 'ml_number_relations_p2_a' }, replacedToolId: 'existing_fractionrelations',
    })
    expect(lower.actualBand).toBe('P3')
    expect(lower.coverageIncomplete).toBe(false)
  })
  it('keeps ASE and VC by default and admits the full original version only as an explicit alternative', () => {
    for (const band of ['J', 'H'] as const) {
      const input = selection(band)
      const ids = (query: CompileRequest) => planMathSupportSlots(band, query).roles.STUDENT.map(slot => slot.tool.id)
      expect(ids(input)).toContain('academic_self_efficacy_mathematics_zh_cn@1.0.0')
      expect(ids(input)).toContain('value_cost_mathematics_zh_cn@1.0.0')
      expect(ids(input)).toContain('ml_reasoning_evidence_' + band.toLowerCase() + '_a')
      const alternative = ids({ ...input, explicitAlternative: 'FULL_ORIGINAL_EXPERIENCE' })
      expect(alternative).toContain('math_student_experience_' + band.toLowerCase() + '_zh_cn')
      expect(alternative.filter(id => /@1\.0\.0|short_gap/.test(id))).toEqual([])
    }
  })
  it('freezes school-scoped policy and reproducible form selection and rejects cross-school configuration', () => {
    const input = { schoolId: 'school-1', episodeId: 'episode-1', confirmedBy: 'teacher-1',
      frozenAt: new Date('2027-02-20T02:00:00Z'), period, retentionPolicy: policy,
      actualBand: 'P1' as const, selection: selection('P1') }
    const frozen = freezeMathSupportSelection(input)
    expect(frozen.snapshotHash).toMatch(/^[a-f0-9]{64}$/)
    expect(frozen.schemaVersion).toBe(2)
    expect(frozen.materialBindings.STUDENT.map(slot => slot.slotKey)).toEqual(frozen.definition.roles.STUDENT.map(slot => slot.slotKey))
    const drafted = frozen.materialBindings.STUDENT.find(slot => slot.family === 'SCALE')!
    expect(drafted).toMatchObject({ scoringVersion: '1.0.0', definitionHash: expect.stringMatching(/^[a-f0-9]{64}$/), admission: 'UNRESOLVED' })
    const secondary = freezeMathSupportSelection({ ...input, actualBand: 'J', selection: selection('J') })
    const reused = secondary.materialBindings.STUDENT.find(slot => slot.toolKey === 'value_cost_mathematics_zh_cn')!
    expect(reused).toMatchObject({ contentVersion: '1.0.0', scoringVersion: '1.0.0', reportVersion: '1.1.0',
      sourceCommitment: '8db7d7822006b919e03b33d0543e37f81b79f426', admission: 'UNRESOLVED' })

    expect(frozen.snapshotHash).toBe(freezeMathSupportSelection(input).snapshotHash)
    expect(frozen.snapshotHash).not.toBe(freezeMathSupportSelection({ ...input, retentionPolicy: { ...policy, version: 2 } }).snapshotHash)
    expect(() => freezeMathSupportSelection({ ...input, period: { ...period, schoolId: 'other-school' } })).toThrow('SCHOOL_CONFIGURATION_MISMATCH')
    expect(() => freezeMathSupportSelection({ ...input, retentionPolicy: { ...policy, active: false } })).toThrow('SCHOOL_CONFIGURATION_MISMATCH')
    const first = assignMathSupportForm('episode-1', 'test-only-salt')
    expect(assignMathSupportForm('episode-1', 'test-only-salt')).toEqual(first)
    expect(assignMathSupportForm('episode-1', 'test-only-salt', first.form).form).not.toBe(first.form)
  })
  it('separates audience and revision from class cohort filters and rejects malformed or reversed windows', () => {
    expect(episodeReportQuerySchema.parse({ audience: 'STUDENT', revision: '2' })).toEqual({ audience: 'STUDENT', revision: 2 })
    expect(episodeReportQuerySchema.safeParse({ audience: 'TEACHER_CLASS' }).success).toBe(false)
    const query = { band: 'P1', toolIdentity: 'math_number@1.0.0:A' }
    expect(classReportQuerySchema.parse({ ...query, dateWindow: '2027-02-01/2027-04-30' }).dateWindow)
      .toEqual({ from: '2027-02-01', to: '2027-04-30' })
    expect(classReportQuerySchema.safeParse({ ...query, dateWindow: '2027-04-30/2027-02-01' }).success).toBe(false)
    expect(classReportQuerySchema.safeParse({ ...query, dateWindow: '2027-02-30/2027-03-01' }).success).toBe(false)
  })
})
