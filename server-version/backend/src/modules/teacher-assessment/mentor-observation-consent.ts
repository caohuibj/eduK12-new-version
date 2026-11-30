import { randomUUID } from 'node:crypto'
import { Prisma, type PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import { hashResearchCredential } from '../survey/identity.service'
import { actorProof, denyAttempt, verifyAttemptExpiry, type ActorProof } from './attempt-access'
import { loadAttempt, type DeliveryProvider } from './attempt-delivery'
import { StudyCommandError } from './study-service'
import { assertTeacherEnrollmentNotErased, fingerprint, withdrawalKey } from './withdrawal-index'

type Tx = Prisma.TransactionClient
const decisionInput = z.object({allowObservation:z.boolean(),expectedRevision:z.number().int().nonnegative()}).strict()
const scope = 'AUTHOR_MENTOR_OBSERVATION' as const
const itemId = 'C-PRACTICE-MENTOR'
const revisionConflict = (currentRevision:number):never => {
  throw new StudyCommandError(409,'REVISION_CONFLICT','导师观察授权已更新，请重新查看',[{path:'expectedRevision',currentRevision}])
}

// Use the same proof and lock order as withdrawal. The teacher can narrow a prior grant after collection closes.
async function consentOwner(tx:Tx,attemptId:string,proof:ActorProof,mayWithdraw:boolean) {
  if (!actorProof.safeParse(proof).success) return denyAttempt()
  const ref = await tx.teacherAttempt.findUnique({where:{id:attemptId},select:{enrollment:{select:{projectId:true}}}})
  if (!ref) return denyAttempt()
  const projectId = ref.enrollment.projectId
  await tx.$queryRaw`SELECT id FROM survey_projects WHERE id=${projectId} FOR SHARE`
  const [identity] = await tx.$queryRaw<{id:string}[]>`SELECT id FROM survey_participants WHERE project_id=${projectId}
    AND research_code=${proof.researchCode} AND credential_hash=${hashResearchCredential(proof.accessCredential)}
    AND ${mayWithdraw ? Prisma.sql`status IN ('ACTIVE','REVOKED','WITHDRAWN')` : Prisma.sql`status='ACTIVE' AND credential_revoked_at IS NULL`} FOR UPDATE`
  if (!identity) return denyAttempt()
  const attempt = await tx.teacherAttempt.findFirst({where:{id:attemptId,sessionKey:'CORE',wave:{in:['T2','T3']},
    enrollment:{projectId,existingIdentityRef:identity.id}},select:{studyId:true}})
  if (!attempt) return denyAttempt()
  return {projectId,identityId:identity.id,actorId:'survey-participant:'+identity.id,studyId:attempt.studyId}
}

async function mentorMaterial(tx:Tx,attemptId:string,proof:ActorProof,provider:DeliveryProvider) {
  const {attempt,access,manifest} = await loadAttempt(tx,{attemptId,...proof},'INCLUDE_SUBMITTED')
  const published = z.object({moduleBindings:z.array(z.object({moduleId:z.string(),kind:z.string(),itemIds:z.array(z.string())}))}).parse(access.manifest.payload)
  if (manifest.scenario!=='C' || !attempt.moduleOrder.includes('C-PRACTICE') ||
      !published.moduleBindings.some(b=>b.moduleId==='C-PRACTICE' && b.kind==='HUMAN_EVIDENCE' && b.itemIds.includes(itemId))) return denyAttempt()
  const catalog = provider('C')
  const material = catalog.humanMaterials?.find(m=>m.itemId===itemId && m.sourceType==='PRACTICE_MENTOR')
  if (!material || catalog.bankId!==manifest.bankId || catalog.bankHash!==manifest.bankHash) {
    throw new StudyCommandError(409,'MANIFEST_CONFLICT','导师观察与发布版本不一致')
  }
  return {access,hash:material.contentHash}
}

const staffJoins = Prisma.sql`JOIN users u ON u.id=g.actor_user_id JOIN survey_accounts a ON a.user_id=u.id
  JOIN survey_researcher_grants r ON r.user_id=u.id JOIN survey_mfa_credentials m ON m.user_id=u.id`
const liveStaff = Prisma.sql`g.revoked_at IS NULL AND g.valid_from<=clock_timestamp() AND g.valid_until>clock_timestamp()
  AND u.account_domain='SURVEY' AND u.is_active AND NOT u.is_frozen AND (u.expires_at IS NULL OR u.expires_at>clock_timestamp())
  AND r.status='ACTIVE' AND m.enabled`

export async function listMentorRequests(db:PrismaClient,attemptId:string,proof:ActorProof,provider:DeliveryProvider,
    collectionEnabled:boolean,rawCursor:unknown) {
  const cursor = z.uuid().optional().parse(rawCursor)?.toLowerCase()
  return db.$transaction(async tx=>{
    const owner = await consentOwner(tx,attemptId,proof,false)
    let material:Awaited<ReturnType<typeof mentorMaterial>>|undefined
    if (collectionEnabled) {
      try {
        material = await mentorMaterial(tx,attemptId,proof,provider)
        await verifyAttemptExpiry(tx,material.access)
      } catch (error) {
        if (!(error instanceof StudyCommandError) || ![403,409,503].includes(error.status)) throw error
        material=undefined
      }
    }
    // A closed study or disabled staff account must never hide a previously recorded permission from its owner.
    const available = Prisma.sql`EXISTS (SELECT 1 FROM teacher_evidence_author_assignments g ${staffJoins}
      WHERE g.id=c.id AND g.actor_user_id<>${owner.identityId} AND g.content_hash=${material?.hash??null}::text AND ${liveStaff})`
    const rows = await tx.$queryRaw<{assignmentId:string;observationUnitId:string;mentorLabel:string;allowed:boolean;revision:number;canAllow:boolean}[]>`
      SELECT c.id AS "assignmentId",c.observation_unit_id AS "observationUnitId",c.mentor_label AS "mentorLabel",
        COALESCE(d.allowed,false) AS allowed,COALESCE(d.revision,0) AS revision,${available} AS "canAllow"
      FROM teacher_evidence_author_assignments c LEFT JOIN LATERAL (
        SELECT allowed,revision FROM teacher_mentor_observation_decisions WHERE assignment_id=c.id ORDER BY revision DESC LIMIT 1
      ) d ON true WHERE c.teacher_attempt_id=${attemptId}::uuid AND c.seat='COACH'
        AND (d.revision IS NOT NULL OR ${available}) ${cursor?Prisma.sql`AND c.id>${cursor}::uuid`:Prisma.empty}
      ORDER BY c.id LIMIT 21`
    return {revision:1,data:{scope,items:rows.slice(0,20),nextCursor:rows.length>20?rows[19].assignmentId:null}}
  })
}

export async function decideMentorObservation(db:PrismaClient,attemptId:string,assignmentId:string,proof:ActorProof,provider:DeliveryProvider,
    raw:unknown,commandKey:unknown,collectionEnabled:boolean,matchRevision?:number) {
  const input = decisionInput.parse(raw)
  const key = z.uuid().parse(commandKey).toLowerCase()
  return db.$transaction(async tx=>{
    const owner = await consentOwner(tx,attemptId,proof,!input.allowObservation)
    const assignment = await tx.teacherEvidenceAuthorAssignment.findFirst({
      where:{id:assignmentId,teacherAttemptId:attemptId,seat:'COACH'},select:{id:true},
    })
    if (!assignment) return denyAttempt()
    const latest = await tx.teacherMentorObservationDecision.findFirst({where:{assignmentId},orderBy:{revision:'desc'}})
    // An initial refusal identifies a currently offered mentor. Withdrawing an existing permission only needs the owner.
    const needsOffer = input.allowObservation || !latest
    if (needsOffer && !collectionEnabled) return denyAttempt()
    const material = needsOffer ? await mentorMaterial(tx,attemptId,proof,provider) : null
    if (material) {
      const [authorized] = await tx.$queryRaw<{id:string}[]>`SELECT g.id FROM teacher_evidence_author_assignments g ${staffJoins}
        WHERE g.id=${assignmentId}::uuid AND g.actor_user_id<>${owner.identityId} AND g.content_hash=${material.hash}
          AND ${liveStaff} AND public.teacher_lock_authority_row(g.tableoid,g.ctid,g.xmin) FOR SHARE OF u,a,r,m`
      if (!authorized) return denyAttempt()
    }
    await assertTeacherEnrollmentNotErased(tx,owner.projectId,owner.studyId,owner.identityId,key)
    const requestHash = fingerprint(await withdrawalKey(tx,owner.projectId),'mentor-observation-consent-v1',
      canonicalHash({attemptId,assignmentId,input,matchRevision:matchRevision??null}))
    const actorKey = {actorId:owner.actorId,idempotencyKey:key}
    const previous = await tx.teacherStudyCommand.findUnique({where:{actorId_idempotencyKey:actorKey}})
    const current = latest?.revision??0
    if (previous && (previous.studyId!==owner.studyId || previous.requestHash!==requestHash)) {
      throw new StudyCommandError(409,'IDEMPOTENCY_CONFLICT','请求键已用于其他操作')
    }
    if (previous) {
      const saved = z.object({revision:z.number()}).parse(previous.result)
      if (saved.revision!==current) return revisionConflict(current)
    } else if (input.expectedRevision!==current || (matchRevision!==undefined && matchRevision!==current)) {
      return revisionConflict(current)
    }
    const decision = !latest || latest.allowed!==input.allowObservation ? await tx.teacherMentorObservationDecision.create({
      data:{id:randomUUID(),assignmentId,revision:current+1,allowed:input.allowObservation},
    }) : latest
    const result = {revision:decision.revision,data:{assignmentId,scope,allowed:decision.allowed}}
    if (!previous) await tx.teacherStudyCommand.create({data:{id:randomUUID(),...actorKey,studyId:owner.studyId,requestHash,result}})
    if (material) {
      await verifyAttemptExpiry(tx,material.access)
      const [live] = await tx.$queryRaw<{id:string}[]>`SELECT g.id FROM teacher_evidence_author_assignments g ${staffJoins}
        WHERE g.id=${assignmentId}::uuid AND ${liveStaff}`
      if (!live) return denyAttempt()
    }
    return result
  })
}
