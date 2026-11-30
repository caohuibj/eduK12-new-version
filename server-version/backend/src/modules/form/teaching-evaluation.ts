import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import { compilePrivateFormRuntime } from '../education-tools/private-tool.form-runtime-adapter'
import type { FormTemplateContent, FormTemplateReport } from './release'

export const teachingEvaluationRole = z.enum(['STUDENT', 'SELF', 'PEER', 'EXPERT'])
export type TeachingEvaluationRole = z.infer<typeof teachingEvaluationRole>

export function teachingEvaluationReference(role: TeachingEvaluationRole) {
  if (role === 'PEER' || role === 'EXPERT') {
    return {
      teachingEvaluationRole: role, fieldObserverRole: role,
      educationExpertApplicability: { schemaVersion: 2, administrations: [
        { population: 'TEACHER', responseMode: 'EXPERT_REPORT', targetKind: 'PERSON' },
      ] },
    }
  }
  return {
    teachingEvaluationRole: role,
    educationApplicability: { schemaVersion: 1, administrations: [
      { population: 'TEACHER', responseMode: role === 'STUDENT' ? 'STUDENT_REPORT' : 'SELF' },
    ] },
  }
}

export function validateTeachingEvaluationRelease(content: FormTemplateContent, report: FormTemplateReport) {
  const role = teachingEvaluationRole.parse(content.reference.teachingEvaluationRole)
  const declaration: Record<string, unknown> = teachingEvaluationReference(role)
  for (const key of ['educationApplicability', 'educationExpertApplicability', 'fieldObserverRole']) {
    if (canonicalHash(content.reference[key] ?? null) !== canonicalHash(declaration[key] ?? null))
      throw Error('TEACHING_EVALUATION_ROLE_MISMATCH')
  }
  if (Object.keys(content.dataCeiling.audiences).length || Object.keys(report.reportVisibility.audiences).length)
    throw Error('TEACHING_EVALUATION_FORM_DISCLOSURE_MUST_BE_EMPTY')
  const { definition } = compilePrivateFormRuntime(content.definition)
  for (const { questions } of definition.pages) for (const question of questions) {
    const choice = ['LIKERT', 'SINGLE'].includes(question.type)
    const optionalNote = role !== 'STUDENT' && ['SHORT_TEXT', 'LONG_TEXT'].includes(question.type) && !question.required
    if (question.materials?.length || question.image || (!choice && !optionalNote) || question.otherOptionKey || question.options.some(option => option.score !== undefined))
      throw Error('TEACHING_EVALUATION_UNSUPPORTED_QUESTION: ' + question.itemKey)
  }
}

/** Historical education forms use their existing authorization contract. A
 * teaching-evaluation release additionally requires its exact Teacher admission. */
export function teachingEvaluationAdmission(product: 'TEACHER' | 'SCHOOL', lock = false) {
  return Prisma.sql`(NOT COALESCE(t.reference->'metadata'->'annotations' ? 'teachingEvaluationRole',false) OR
    (${product}='TEACHER' AND EXISTS (SELECT 1 FROM survey_tool_policies policy
      WHERE policy.product='TEACHER' AND policy.resource_key='governed-release:'||t.id
      AND policy.fingerprint=t.snapshot_hash AND policy.decision='APPROVED' AND NOT policy.paused
      ${lock ? Prisma.sql`FOR SHARE OF policy` : Prisma.empty})))`
}
