import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { PrismaClient } from '@prisma/client'
import { canonicalHash } from '../assessment-runtime/canonical'
import { hashResearchCredential } from '../survey/identity.service'
import { assignTeacherForms } from './cohort-allocation'
import { assertTeacherEnrollmentNotErased } from './withdrawal-index'
import { participantRuntimeBlocker } from './study-publication'
import { StudyCommandError } from './study-service'

const teachingStatus = z.enum(['PRE_SERVICE','APPLICANT','NEW_TEACHER','IN_SERVICE'])
const inputSchema = z.object({
  consentAccepted:z.boolean().default(false),consentVersion:z.string().trim().min(1).optional(),
  eligibilityDeclarations:z.object({adult:z.boolean(),teachingStatus}).strict(),
}).strict()
const profileSchema = z.object({synthetic:z.boolean(),adultStatus:z.enum(['ADULT','MINOR','UNKNOWN']),
  teachingStatus,readsChinese:z.boolean(),ordinaryK12:z.boolean(),currentlyTeaching:z.boolean(),taughtInLastYear:z.boolean(),
  teachingMonths:z.number().int().nonnegative().nullable()})
export const teacherConsentTerms = z.object({ draft:z.object({mode:z.enum(['DEMO','RESEARCH','DEVELOPMENT']),scenario:z.enum(['A','B','C']),consentVersion:z.literal('1.0.0')}),
  allowsDeclaredAdult:z.boolean().default(false) })
export type TeacherEligibilityProfile = z.infer<typeof profileSchema>
type Terms = z.infer<typeof teacherConsentTerms>
const eligible = ():never => {throw new StudyCommandError(403,'INELIGIBLE','当前参加条件未满足')}
const denied = ():never => {throw new StudyCommandError(403,'SCOPE_DENIED','当前参与凭据不可用于此研究')}
function requireConsent(body: z.infer<typeof inputSchema>, terms:Terms) {
  if (!body.consentAccepted || body.consentVersion !== terms.draft.consentVersion)
    throw new StudyCommandError(403,'CONSENT_REQUIRED','请阅读并确认当前版本的研究说明')
}

export function resolveTeacherEligibility(body:z.infer<typeof inputSchema>, terms:Terms, rawProfile:unknown) {
  requireConsent(body,terms)
  const parsed = profileSchema.safeParse(rawProfile)
  if (!parsed.success) return eligible()
  const profile = parsed.data, stage=body.eligibilityDeclarations.teachingStatus
  if (profile.synthetic !== (terms.draft.mode === 'DEMO') || !body.eligibilityDeclarations.adult || profile.adultStatus === 'MINOR' ||
      (profile.adultStatus === 'UNKNOWN' && !terms.allowsDeclaredAdult) || !profile.readsChinese || !profile.ordinaryK12 || stage !== profile.teachingStatus) return eligible()
  if (terms.draft.scenario === 'A') {
    if (stage === 'IN_SERVICE' || (profile.teachingMonths !== null && profile.teachingMonths >= 24) ||
        (stage === 'NEW_TEACHER' && profile.teachingMonths === null)) return eligible()
  } else if (!['NEW_TEACHER','IN_SERVICE'].includes(stage) || !(profile.currentlyTeaching || (terms.draft.scenario === 'C' && profile.taughtInLastYear))) return eligible()
  return {adultEvidence:profile.adultStatus === 'ADULT' ? 'VERIFIED' as const : 'DECLARED' as const,teachingStatus:stage,synthetic:profile.synthetic}
}

const context = z.object({studyId:z.uuid(),key:z.uuid(),accessCredential:z.string().regex(/^[A-Za-z0-9_-]{43}$/),researchCode:z.string().regex(/^R-[A-Z0-9]{8,32}$/)}).strict()
type EnrollResult = {data:{ enrollmentId:string;allowedWaves:string[];adultEvidence:string };revision:number}
export async function enrollTeacherParticipant(db:PrismaClient, request:z.infer<typeof context>, body:unknown):Promise<EnrollResult> {
  const proof = context.safeParse(request)
  if (!proof.success) return denied()
  const payload = inputSchema.parse(body)
  const studyId = proof.data.studyId.toLowerCase(), key=proof.data.key.toLowerCase()
  const credentialHash = hashResearchCredential(proof.data.accessCredential)
  return db.$transaction(async tx => {
    // Enrollment checks the published project and current participant identity. License resolution belongs to publication.
    const [scope] = await tx.$queryRaw<{projectId:string;identityId:string;terms:unknown;allocationKeyCipher:string|null}[]>`
      SELECT st.project_id AS "projectId", identity.id AS "identityId", m.publication_terms AS terms, st.allocation_key_cipher AS "allocationKeyCipher"
      FROM teacher_studies st JOIN teacher_manifests m ON m.study_id=st.id AND m.id=st.reserved_manifest_id
      JOIN teacher_project_scopes s ON s.project_id=st.project_id AND s.organization_id=st.organization_id
      JOIN organizations o ON o.id=s.organization_id JOIN survey_projects p ON p.id=s.project_id
      JOIN survey_participants identity ON identity.project_id=p.id
      WHERE st.id=${studyId}::uuid AND st.study_enabled AND st.status='ACTIVE' AND st.allowed_entry='SURVEY'
        AND o.status='ACTIVE' AND p.status='ACTIVE' AND p.collection_mode='LINKED_WAVES' AND p.owner_user_id=st.owner_id AND s.authorized_owner_id=st.owner_id
        AND s.revoked_at IS NULL AND (s.valid_until IS NULL OR s.valid_until>clock_timestamp())
        AND identity.research_code=${proof.data.researchCode} AND identity.credential_hash=${credentialHash}
        AND identity.status='ACTIVE' AND identity.credential_revoked_at IS NULL
      AND public.teacher_lock_authority_row(s.tableoid,s.ctid,s.xmin)
      FOR SHARE OF st,o,p FOR UPDATE OF identity`
    if (!scope) return denied()
    const terms = teacherConsentTerms.parse(scope.terms)
    await assertTeacherEnrollmentNotErased(tx,scope.projectId,studyId,scope.identityId,key)
    requireConsent(payload,terms)
    const existing = await tx.teacherEnrollment.findUnique({where:{studyId_existingIdentityRef:{studyId,existingIdentityRef:scope.identityId}}})
    if (existing?.withdrawnAt) throw new StudyCommandError(403,'WITHDRAWN','已撤回参加')
    const unavailable=participantRuntimeBlocker(terms.draft.mode)
    if (unavailable && !existing) throw new StudyCommandError(409,unavailable.code,unavailable.message)
    const actorId='survey-participant:'+scope.identityId
    const requestHash=canonicalHash({operation:'enroll',studyId,payload})
    const receipt=await tx.teacherStudyCommand.findUnique({where:{actorId_idempotencyKey:{actorId,idempotencyKey:key}}})
    if (receipt && requestHash !== receipt.requestHash) throw new StudyCommandError(409,'IDEMPOTENCY_CONFLICT','请求键已用于其他入组请求')
    const [profile] = await tx.$queryRaw<(TeacherEligibilityProfile & {id:string;evidenceRef:string;cohortCode:string|null})[]>`
      SELECT id,evidence_ref AS "evidenceRef",synthetic,adult_status AS "adultStatus",teaching_status AS "teachingStatus",
        reads_chinese AS "readsChinese",ordinary_k12 AS "ordinaryK12",currently_teaching AS "currentlyTeaching",
        taught_in_last_year AS "taughtInLastYear",teaching_months AS "teachingMonths",cohort_code AS "cohortCode"
      FROM teacher_participant_eligibility e WHERE participant_id=${scope.identityId} AND project_id=${scope.projectId}
        AND revoked_at IS NULL AND (synthetic OR valid_until IS NOT NULL) AND verified_at<=clock_timestamp() AND (valid_until IS NULL OR valid_until>clock_timestamp())
        AND public.teacher_lock_authority_row(e.tableoid,e.ctid,e.xmin)`
    const facts=resolveTeacherEligibility(payload,terms,profile)
    const row=existing ?? await tx.teacherEnrollment.create({data:{id:randomUUID(),studyId,projectId:scope.projectId,
      existingIdentityRef:scope.identityId,participantPseudonym:randomUUID(),...facts,eligibilityDigest:canonicalHash(profile),
      consentVersion:terms.draft.consentVersion,consentAt:new Date()}})
    if (terms.draft.scenario === 'C') {
      if (!existing) {
        if (!scope.allocationKeyCipher) throw new StudyCommandError(409,'COHORT_PLAN_REQUIRED','此研究发布时未冻结培训队列，请联系研究负责人')
        await assignTeacherForms(tx,row,profile.cohortCode,scope.terms,scope.allocationKeyCipher)
      } else if (scope.allocationKeyCipher && !await tx.teacherFormAssignment.findUnique({where:{enrollmentId:row.id},select:{enrollmentId:true}})) {
        throw new StudyCommandError(409,'ALLOCATION_UNAVAILABLE','原分派记录不可用，请联系研究负责人')
      }
    }
    const result:EnrollResult={data:{enrollmentId:row.id,adultEvidence:row.adultEvidence,allowedWaves:terms.draft.scenario==='C'?['T0','T1','T2','T3']:['SINGLE']},revision:row.revision}
    if (!receipt) await tx.teacherStudyCommand.create({data:{id:randomUUID(),actorId,idempotencyKey:key,studyId,requestHash,result}})
    const [valid]=await tx.$queryRaw<{ok:boolean}[]>`SELECT (s.valid_until IS NULL OR s.valid_until>clock_timestamp()) AND
      (e.valid_until IS NULL OR e.valid_until>clock_timestamp()) AS ok FROM teacher_project_scopes s
      JOIN teacher_participant_eligibility e ON e.project_id=s.project_id WHERE s.project_id=${scope.projectId} AND e.id=${profile.id}::uuid`
    if (!valid?.ok) return denied()
    return receipt ? receipt.result as EnrollResult : result
  })
}
