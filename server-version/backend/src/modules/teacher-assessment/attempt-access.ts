import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { hashResearchCredential } from '../survey/identity.service'
import { resolveTeacherEligibility, teacherConsentTerms } from './enrollment'
import { participantRuntimeBlocker } from './study-publication'
import { StudyCommandError } from './study-service'

export const actorProof = z.object({accessCredential:z.string().regex(/^[A-Za-z0-9_-]{43}$/),researchCode:z.string().regex(/^R-[A-Z0-9]{8,32}$/)})
export type ActorProof = z.infer<typeof actorProof>
export const denyAttempt=():never=>{throw new StudyCommandError(403,'SCOPE_DENIED','当前身份不能访问此作答')}

export async function participantAttemptAccess(tx:Prisma.TransactionClient,enrollmentId:string,proof:ActorProof) {
  if (!actorProof.safeParse(proof).success) return denyAttempt()
  const ref=await tx.teacherEnrollment.findUnique({where:{id:enrollmentId},select:{projectId:true}})
  if (!ref) return denyAttempt()
  // Survey operations lock the project before its participant. Re-read related records under that participant lock.
  const [project]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM survey_projects WHERE id=${ref.projectId} AND status='ACTIVE' AND collection_mode='LINKED_WAVES' FOR SHARE`
  if (!project) return denyAttempt()
  const [actor]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM survey_participants WHERE project_id=${ref.projectId}
    AND research_code=${proof.researchCode} AND credential_hash=${hashResearchCredential(proof.accessCredential)}
    AND status='ACTIVE' AND credential_revoked_at IS NULL FOR UPDATE`
  if (!actor) return denyAttempt()
  return loadLockedTeacherEnrollment(tx,enrollmentId,actor.id)
}

// The caller has authenticated its principal and locked this Survey participant in the same transaction.
export async function loadLockedTeacherEnrollment(tx:Prisma.TransactionClient,enrollmentId:string,identityId:string) {
  const enrollment=await tx.teacherEnrollment.findUnique({where:{id:enrollmentId}})
  if (!enrollment || enrollment.existingIdentityRef!==identityId) return denyAttempt()
  if (enrollment.withdrawnAt) throw new StudyCommandError(403,'WITHDRAWN','已撤回参加')
  const [locked]=await tx.$queryRaw<{profileId:string;scopeExpiry:string|null;profileExpiry:string|null;firstExposureAt:string|null}[]>`
    SELECT e.id AS "profileId", to_char(s.valid_until AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "scopeExpiry",
      to_char(e.valid_until AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "profileExpiry",
      to_char(n.first_exposure_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "firstExposureAt"
    FROM teacher_enrollments n JOIN teacher_studies st ON st.id=n.study_id
    JOIN teacher_project_scopes s ON s.project_id=st.project_id AND s.organization_id=st.organization_id
    JOIN organizations o ON o.id=s.organization_id JOIN survey_projects p ON p.id=s.project_id
    JOIN teacher_participant_eligibility e ON e.participant_id=n.existing_identity_ref AND e.project_id=p.id
    WHERE n.id=${enrollmentId}::uuid AND st.study_enabled AND st.status IN ('ACTIVE','CLOSED') AND st.allowed_entry='SURVEY'
      AND o.status='ACTIVE' AND p.status='ACTIVE' AND p.collection_mode='LINKED_WAVES'
      AND p.owner_user_id=st.owner_id AND s.authorized_owner_id=st.owner_id AND s.revoked_at IS NULL
      AND (s.valid_until IS NULL OR s.valid_until>clock_timestamp()) AND e.revoked_at IS NULL
      AND (e.synthetic OR e.valid_until IS NOT NULL) AND e.verified_at<=clock_timestamp()
      AND (e.valid_until IS NULL OR e.valid_until>clock_timestamp()) AND public.teacher_lock_authority_row(s.tableoid,s.ctid,s.xmin) AND public.teacher_lock_authority_row(e.tableoid,e.ctid,e.xmin)
      FOR SHARE OF st,o,p,n`
  if (!locked) return denyAttempt()
  const study=await tx.teacherStudy.findUniqueOrThrow({where:{id:enrollment.studyId},select:{id:true,status:true,ownerId:true,reservedManifestId:true,manifest:true}})
  const manifest=study.manifest
  if (!manifest || study.reservedManifestId!==manifest.id) throw new StudyCommandError(409,'MANIFEST_CONFLICT','发布清单不可用')
  const profile=await tx.teacherParticipantEligibility.findUniqueOrThrow({where:{id:locked.profileId}})
  const terms=teacherConsentTerms.parse(manifest.publicationTerms)
  const unavailable=participantRuntimeBlocker(terms.draft.mode)
  if (unavailable) throw new StudyCommandError(409,unavailable.code,unavailable.message)
  const stage=z.enum(['PRE_SERVICE','APPLICANT','NEW_TEACHER','IN_SERVICE']).parse(enrollment.teachingStatus)
  resolveTeacherEligibility({consentAccepted:true,consentVersion:enrollment.consentVersion,
    eligibilityDeclarations:{adult:true,teachingStatus:stage}},terms,profile)
  return {actorId:'survey-participant:'+identityId,enrollment,study,manifest,terms,...locked}
}

export async function verifyAttemptExpiry(tx:Prisma.TransactionClient,access:Awaited<ReturnType<typeof participantAttemptAccess>>) {
  const [record]=await tx.$queryRaw<{ok:boolean}[]>`SELECT (s.valid_until IS NULL OR s.valid_until>clock_timestamp())
    AND (e.valid_until IS NULL OR e.valid_until>clock_timestamp()) AS ok FROM teacher_project_scopes s
    JOIN teacher_participant_eligibility e ON e.project_id=s.project_id
    WHERE s.project_id=${access.enrollment.projectId} AND e.id=${access.profileId}::uuid`
  if (!record?.ok) return denyAttempt()
}
