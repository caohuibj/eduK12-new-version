import { createHash } from 'node:crypto'
import { canonicalHash, retainImmutableCanonicalValue } from '../assessment-runtime/canonical'
import {
  getMathSupportExposure, getMathSupportProfile, getMathSupportTool, kitVersion, mathSupportManifestHash, reportIdentity,
  type MathSupportBand, type MathSupportRole, type MathSupportTool,
} from './catalog'
import type { MathSupportReusePin } from './reuse-measurements'
import { bindPlannedMathSupportMaterial } from './material-bindings'
import { compileRequestSchema, schoolPeriodSchema, schoolRetentionPolicySchema, type CompileRequest, curriculumConfirmationSchema } from './contracts'

export class MathSupportPlanError extends Error {
  constructor(readonly code: 'PROFILE_MISMATCH' | 'INVALID_ALTERNATIVE' | 'INVALID_OPTIONAL_TOOL' | 'SCHOOL_CONFIGURATION_MISMATCH') {
    super(code)
  }
}

export type MathSupportSlot = {
  slotKey: string
  segment: number
  materialBand: MathSupportBand
  tool: MathSupportTool
  confirmationKey?: string
  state: 'READY_TO_RESOLVE' | 'NOT_ADMINISTERED'
  reason?: 'PREREQUISITE_NOT_CONFIRMED' | 'SOURCE_ADMISSION_UNAVAILABLE'
  replacedToolId?: string
}

export function planMathSupportSlots(actualBand: MathSupportBand, raw: CompileRequest) {
  const input = compileRequestSchema.parse(raw)
  const profile = getMathSupportProfile(input.protocolKey)
  if (!profile || profile.band !== actualBand || profile.form !== input.form)
    throw new MathSupportPlanError('PROFILE_MISMATCH')

  const optional = new Set(input.optionalStudentTools)
  const skipped = new Set(input.skipUnavailableSources)
  if (skipped.size !== input.skipUnavailableSources.length) throw new MathSupportPlanError('INVALID_OPTIONAL_TOOL')
  if (optional.size !== input.optionalStudentTools.length || [...optional].some(id => !profile.optionalStudentTools.includes(id))
    || [...optional].filter(id => getMathSupportTool(id).kind === 'COGNITIVE_LEARNING').length > profile.optionalLearningMaxPerSession)
    throw new MathSupportPlanError('INVALID_OPTIONAL_TOOL')

  const rule = profile.explicitAlternatives.find(entry => entry.materialBand === input.materialBandOverride
    && entry.when === 'PREREQUISITE_NOT_CONFIRMED_AND_LOWER_FIXED_MATERIAL_EXPLICITLY_CHOSEN')
  const original = profile.explicitAlternatives.find(entry => entry.when === 'EXPLICIT_FULL_ORIGINAL_SELECTION')
  if ((input.materialBandOverride && !rule) || (input.explicitAlternative && !original))
    throw new MathSupportPlanError('INVALID_ALTERNATIVE')

  function slot(id: string, segment: number, materialBand = actualBand, replacedToolId?: string): MathSupportSlot {
    const tool = getMathSupportTool(id)
    const exposure = getMathSupportExposure(id)
    const base = {
      slotKey: replacedToolId ?? id, segment, materialBand, tool,
      ...(exposure ? { confirmationKey: exposure.confirmationKey } : {}),
      ...(replacedToolId ? { replacedToolId } : {}),
    }
    if (skipped.has(base.slotKey)) {
      if (tool.origin !== 'REUSE' || tool.defaultDependency) throw new MathSupportPlanError('INVALID_OPTIONAL_TOOL')
      return { ...base, state: 'NOT_ADMINISTERED', reason: 'SOURCE_ADMISSION_UNAVAILABLE' }
    }
    return exposure && input.knowledgeStates[exposure.confirmationKey] !== 'TAUGHT'
      ? { ...base, state: 'NOT_ADMINISTERED', reason: 'PREREQUISITE_NOT_CONFIRMED' }
      : { ...base, state: 'READY_TO_RESOLVE' }
  }

  let lowerApplied = false
  const student = [slot(profile.contextForm, 1)]
  profile.studentSegments.forEach((segment, i) => {
    for (const id of segment) {
      if (input.explicitAlternative && original?.replace.includes(id)) {
        if (id === original.replace[0]) student.push(slot(original.with[0], i + 1))
        continue
      }
      const planned = slot(id, i + 1)
      if (rule?.replace.includes(id) && planned.state === 'NOT_ADMINISTERED') {
        const lower = slot(rule.with[0], i + 1, rule.materialBand, id)
        lowerApplied = true
        student.push(lower.state === 'READY_TO_RESOLVE' ? lower : planned)
      } else student.push(planned)
    }
  })
  if (input.materialBandOverride && !lowerApplied) throw new MathSupportPlanError('INVALID_ALTERNATIVE')
  student.push(slot(profile.endForm, profile.studentSegments.length))
  student.push(...profile.optionalStudentTools.filter(id => optional.has(id)).map(id => slot(id, profile.studentSegments.length + 1)))

  const roleSlots = (role: typeof profile.parent, includeSituations = false) =>
    [role.contextForm, ...role.tools, ...(includeSituations ? role.optional ?? [] : [])].map(id => slot(id, 1))
  const roles: Record<MathSupportRole, MathSupportSlot[]> = {
    STUDENT: student,
    PARENT: roleSlots(profile.parent, input.includeParentSituations),
    TEACHER_CLASS: roleSlots(profile.teacherClass, input.includeTeacherSituations),
    TEACHER_OBSERVER: roleSlots(profile.teacherObserver),
  }
  return {
    protocolKey: profile.protocolKey,
    actualBand,
    form: profile.form,
    maxSegmentMinutes: profile.maxSegmentMinutes,
    ...(input.materialBandOverride ? { materialBandOverride: input.materialBandOverride, overrideReason: input.overrideReason } : {}),
    accommodations: input.accommodations,
    coverageIncomplete: student.some(entry => entry.state === 'NOT_ADMINISTERED'),
    roles,
  }
}

export function assignMathSupportForm(episodeId: string, counterbalanceSalt: string, previousForm?: 'A' | 'B') {
  if (!episodeId || !counterbalanceSalt || episodeId.includes('|') || counterbalanceSalt.includes('|'))
    throw new MathSupportPlanError('PROFILE_MISMATCH')
  const seed = createHash('sha256').update([kitVersion, episodeId, counterbalanceSalt].join('|')).digest()
  return { algorithm: 'math-support-form-v1', form: previousForm ? previousForm === 'A' ? 'B' : 'A' : seed[0] % 2 ? 'B' : 'A' } as const
}

/** The caller obtains these records through school-scoped configuration, then persists the hash with the role assignments. */
export function freezeMathSupportSelection(input: {
  schoolId: string
  episodeId: string
  confirmedBy: string
  frozenAt: Date
  period: unknown
  retentionPolicy: unknown
  actualBand: MathSupportBand
  selection: CompileRequest
  curriculumConfirmation?: unknown
  reuseScalePins?: Record<string, MathSupportReusePin>
  reuseCognitivePins?: Record<string, MathSupportReusePin>
}) {
  const period = schoolPeriodSchema.parse(input.period)
  const retentionPolicy = schoolRetentionPolicySchema.parse(input.retentionPolicy)
  const frozenAt = input.frozenAt.toISOString()
  if (period.schoolId !== input.schoolId || retentionPolicy.schoolId !== input.schoolId || !retentionPolicy.active
    || !input.schoolId || !input.episodeId || !input.confirmedBy)
    throw new MathSupportPlanError('SCHOOL_CONFIGURATION_MISMATCH')
  const definition = planMathSupportSlots(input.actualBand, input.selection)
  const curriculumConfirmation = curriculumConfirmationSchema.nullish().parse(input.curriculumConfirmation) ?? null
  const materialBindings = {
    STUDENT: definition.roles.STUDENT.map(bindPlannedMathSupportMaterial),
    PARENT: definition.roles.PARENT.map(bindPlannedMathSupportMaterial),
    TEACHER_CLASS: definition.roles.TEACHER_CLASS.map(bindPlannedMathSupportMaterial),
    TEACHER_OBSERVER: definition.roles.TEACHER_OBSERVER.map(bindPlannedMathSupportMaterial),
  }
  const payload = {
    schemaVersion: 2 as const, kitVersion, mathSupportManifestHash, reportIdentity,
    schoolId: input.schoolId, episodeId: input.episodeId, confirmedBy: input.confirmedBy, frozenAt,
    period, retentionPolicy, definition, materialBindings, curriculumConfirmation,
    ...(input.reuseCognitivePins && Object.keys(input.reuseCognitivePins).length ? { reuseCognitivePins: input.reuseCognitivePins } : {}),
    ...(input.reuseScalePins && Object.keys(input.reuseScalePins).length ? { reuseScalePins: input.reuseScalePins } : {}),
    ...(input.selection.ageMonths !== undefined ? { ageMonths: input.selection.ageMonths } : {}),
  }
  return retainImmutableCanonicalValue({ ...structuredClone(payload), snapshotHash: canonicalHash(payload) })
}
