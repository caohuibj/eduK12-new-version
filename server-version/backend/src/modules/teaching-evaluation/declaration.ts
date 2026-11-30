import { canonicalHash } from '../assessment-runtime/canonical'
import { teachingEvaluationReference, validateTeachingEvaluationRelease } from '../form/teaching-evaluation'
import { formGitContentSchema, formTemplateReportSchema, prepareFormRelease, verifyFormRepresentativeCase } from '../form/release'
import { buildGovernedFormRelease } from '../form/publication'
import { GIT_RELEASE_ACTOR_ID } from '../../utils/gitReleaseIdentity'
import type { listTeachingEvaluationForms } from './bank'

export type PreparedForm = ReturnType<typeof listTeachingEvaluationForms> extends Iterable<infer T> ? T : never
export const version = '0.2.0'

export function declarations(form: PreparedForm) {
  const answers: Record<string, string> = {}
  const missing: Array<{ itemKey: string; reason: 'SHOWN_MISSING' }> = []
  // Independent expected answers cover all response options and skipped notes.
  for (const [index, question] of form.definition.pages.flatMap(page => page.questions).entries()) {
    if (question.options.length) answers[question.itemKey] = question.options[index % question.options.length].optionKey
    else missing.push({itemKey: question.itemKey, reason: 'SHOWN_MISSING'})
  }
  const policy = {schemaVersion: 1, policyVersion: version, audiences: {}, unknownAudience: 'DENY'}
  const content = {
    schemaVersion: 1, toolKey: form.toolKey, version, title: form.title, definition: form.definition,
    dataCeiling: policy, statement: '课堂教学改进试用题本。各题按作答分布解释，未经实测校准。',
    classificationTags: [],
    reference: {...form.reference, language: 'zh-CN', ...teachingEvaluationReference(form.role)},
    representativeCase: {synthetic: true, answers, expected: {rawAnswers: {...answers}, missing}},
  }
  const contentHash = canonicalHash(content)
  const report = {
    schemaVersion: 1, toolKey: form.toolKey, version, contentVersion: version, contentHash,
    reportVisibility: policy,
    template: {title: '已提交课堂反馈', blocks: [{type: 'TEXT', text: '本次填写已完成。'}], limitations: []},
  }
  const index = {schemaVersion: 1, toolKey: form.toolKey, releases: [{
    releaseKey: version, contentVersion: version, reportVersion: version, contentHash, reportHash: canonicalHash(report),
    state: 'HOLD', allowedEntries: ['TEACHER'],
  }]}
  return {content, report, index}
}

export function candidateArtifact(form: PreparedForm) {
  const files = declarations(form)
  const { representativeCase, ...content } = formGitContentSchema.parse(files.content)
  const report = formTemplateReportSchema.parse(files.report)
  const { contentHash, reportHash } = files.index.releases[0]
  validateTeachingEvaluationRelease(content, report)
  const prepared = prepareFormRelease(content, report, contentHash, reportHash)
  verifyFormRepresentativeCase(prepared.definition, representativeCase)
  return buildGovernedFormRelease(GIT_RELEASE_ACTOR_ID, {
    requestId: '00000000-0000-4000-8000-000000000001', releaseKey: version, content, report, prepared,
  })
}
