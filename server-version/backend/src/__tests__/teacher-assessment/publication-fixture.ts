import type { PublicationCatalog, TeacherPublicationAuthority, TeacherStudyDraft } from '../../modules/teacher-assessment/study-publication'
export const digest = 'a'.repeat(64)
const versions = {spec:'1.0.0',content:'1.0.0', scoring:'1.0.0', report:'1.0.0'} as const
const base = {bankHash:digest,contentHash:digest,contentVersion:versions.content,scoringVersion:versions.scoring,reportVersion:versions.report}
export const catalog: PublicationCatalog = {
  scenario:'A',specVersion:'1.0.0',bankId:'synthetic-bank',bankHash:digest,sourceCommit:'a'.repeat(40),versions,wavePlan:{scenario:'A',waves:{CORE:['test-core']}},required:['test-core'],feedbackPolicy:digest,
  bindings:[
    {...base,moduleId:'test-core',kind:'PARTICIPANT_RUNTIME',itemIds:['test-1']},
    {...base,moduleId:'test-human',kind:'HUMAN_EVIDENCE',itemIds:['test-2']},
    {...base,moduleId:'test-unavailable',kind:'PARTICIPANT_RUNTIME',itemIds:['test-3']},
  ],
  runtimes:{'test-core':{instrumentKey:'test-core',instrumentVersion:'1.0.0',definitionHash:digest,compiledRuntimeHash:digest}},
  external:[{identity:{instrumentKey:'test-scale',instrumentVersion:'1'},scoring:{scoringVersion:'2'},sourceSha256:digest}],
}
export const draft: TeacherStudyDraft = { scenario:'A',mode:'DEMO',purpose:'RESEARCH_AND_DEVELOPMENT',timezone:'Asia/Shanghai',
  consentVersion:'1.0.0',retentionDays:30,selectedModules:['test-human','test-core'],optionalScaleBindings:[] }
export const authority: TeacherPublicationAuthority = { manifestId:'dbb694b8-b96d-4b22-a946-ca45634ee639',
  organizationId:'test-org', audiencePolicyHash:digest, wavePlanRef:'test-wave', scaleReceipts:[] }
