import { Prisma } from '@prisma/client'
import { denyAttempt, loadLockedTeacherEnrollment, verifyAttemptExpiry } from './attempt-access'

export type RatingAccount = {userId:string;tokenVersion:number;projectId?:string}
type Subject = {id:string;existingIdentityRef:string;projectId:string}

export async function lockRatingAuthority(tx:Prisma.TransactionClient,account:RatingAccount,subject:Subject,grantId:string,
    kind:'REVIEWER'|'SUPERVISOR') {
  const table=kind==='REVIEWER' ? Prisma.sql`teacher_artifact_rating_assignments` : Prisma.sql`teacher_artifact_rating_supervisors`
  if (subject.existingIdentityRef===account.userId || (account.projectId && subject.projectId!==account.projectId)) return denyAttempt()
  const [project] = await tx.$queryRaw<{id:string}[]>`SELECT id FROM survey_projects WHERE id=${subject.projectId}
    AND status='ACTIVE' AND collection_mode='LINKED_WAVES' FOR SHARE`
  if (!project) return denyAttempt()
  const [identity] = await tx.$queryRaw<{id:string}[]>`SELECT id FROM survey_participants WHERE id=${subject.existingIdentityRef}
    AND project_id=${project.id} AND status='ACTIVE' AND credential_revoked_at IS NULL FOR UPDATE`
  if (!identity) return denyAttempt()
  const access = await loadLockedTeacherEnrollment(tx,subject.id,identity.id)
  const [authorized] = await tx.$queryRaw<{id:string}[]>`SELECT g.id FROM ${table} g
    JOIN users u ON u.id=g.actor_user_id JOIN survey_accounts a ON a.user_id=u.id
    JOIN survey_researcher_grants r ON r.user_id=u.id JOIN survey_mfa_credentials m ON m.user_id=u.id
    WHERE g.id=${grantId}::uuid AND g.actor_user_id=${account.userId} AND g.revoked_at IS NULL
      AND g.valid_from<=clock_timestamp() AND g.valid_until>clock_timestamp()
      AND u.token_version=${account.tokenVersion} AND u.account_domain='SURVEY' AND u.is_active AND NOT u.is_frozen
      AND (u.expires_at IS NULL OR u.expires_at>clock_timestamp()) AND r.status='ACTIVE' AND m.enabled
      AND public.teacher_lock_authority_row(g.tableoid,g.ctid,g.xmin) FOR SHARE OF u,a,r,m`
  if (!authorized) return denyAttempt()
  const verify=async()=>{
    await verifyAttemptExpiry(tx,access)
    const [live] = await tx.$queryRaw<{ok:boolean}[]>`SELECT g.valid_from<=clock_timestamp() AND g.valid_until>clock_timestamp()
      AND (u.expires_at IS NULL OR u.expires_at>clock_timestamp()) AS ok FROM ${table} g
      JOIN users u ON u.id=g.actor_user_id WHERE g.id=${grantId}::uuid`
    if (!live?.ok) return denyAttempt()
  }
  return {access,verify}
}
