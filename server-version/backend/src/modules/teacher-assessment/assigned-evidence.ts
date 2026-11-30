import { randomUUID } from 'node:crypto'
import { type Prisma, type PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { decryptField } from '../../utils/encryption'
import { canonicalHash } from '../assessment-runtime/canonical'
import { denyAttempt, loadLockedTeacherEnrollment, verifyAttemptExpiry } from './attempt-access'
import { allowTeacherResume } from './attempt-start'
import { attemptManifest } from './attempt-plan'
import type { DeliveryProvider } from './attempt-delivery'
import { evidenceResult, writeTeacherEvidence } from './evidence-record'
import { evidenceCreate, evidenceSeal, observationPayload, observationFormFields, validateObservationFields } from './observation-artifact'
import { StudyCommandError } from './study-service'
import { withdrawalKey, fingerprint } from './withdrawal-index'

type Tx = Prisma.TransactionClient
type Action = { operation:'form'; assignmentId:string } | { operation:'read'|'seal'; artifactId:string } |
  { operation:'create'; attemptId:string }
type Account = { userId:string; tokenVersion:number; projectId?:string }
const currentAuthor = (userId:string) => 'survey-user:' + userId

async function loadAuthorSlot(tx:Tx, account:Account, action:Action, input:z.infer<typeof evidenceCreate>|undefined, provider:DeliveryProvider) {
  let where:Prisma.TeacherEvidenceAuthorAssignmentWhereInput
  if (action.operation === 'create') {
    where = {teacherAttemptId:action.attemptId,itemId:input!.itemId,sourceType:input!.sourceType,observationUnitId:input!.observationUnitId}
  } else if (action.operation === 'form') {
    where = {id:action.assignmentId}
  } else {
    where = {artifacts:{some:{id:action.artifactId,authorRef:currentAuthor(account.userId)}}}
  }
  const grant = await tx.teacherEvidenceAuthorAssignment.findFirst({
    where:{...where,actorUserId:account.userId,revokedAt:null},
    include:{attempt:{select:{enrollment:{select:{id:true,projectId:true,existingIdentityRef:true}}}}},
  })
  if (!grant) return denyAttempt()
  const subject = grant.attempt.enrollment
  if ((account.projectId && account.projectId !== subject.projectId) || subject.existingIdentityRef === account.userId) return denyAttempt()
  // Withdrawal and participant commands acquire the project before the linked Survey identity.
  const [project] = await tx.$queryRaw<{id:string}[]>`SELECT id FROM survey_projects WHERE id=${subject.projectId}
    AND status='ACTIVE' AND collection_mode='LINKED_WAVES' FOR SHARE`
  if (!project) return denyAttempt()
  const [identity] = await tx.$queryRaw<{id:string}[]>`SELECT id FROM survey_participants WHERE id=${subject.existingIdentityRef}
    AND project_id=${subject.projectId} AND status='ACTIVE' AND credential_revoked_at IS NULL FOR UPDATE`
  if (!identity) return denyAttempt()
  const access = await loadLockedTeacherEnrollment(tx,subject.id,identity.id)
  const [authorized] = await tx.$queryRaw<{id:string}[]>`SELECT g.id FROM teacher_evidence_author_assignments g
    JOIN users u ON u.id=g.actor_user_id JOIN survey_accounts a ON a.user_id=u.id
    JOIN survey_researcher_grants r ON r.user_id=u.id JOIN survey_mfa_credentials m ON m.user_id=u.id
    WHERE g.id=${grant.id}::uuid AND g.actor_user_id=${account.userId} AND g.revoked_at IS NULL
      AND g.valid_from<=clock_timestamp() AND g.valid_until>clock_timestamp()
      AND u.token_version=${account.tokenVersion} AND u.account_domain='SURVEY' AND u.is_active AND NOT u.is_frozen AND (u.expires_at IS NULL OR u.expires_at>clock_timestamp())
      AND r.status='ACTIVE' AND m.enabled AND public.teacher_lock_authority_row(g.tableoid,g.ctid,g.xmin)
    FOR SHARE OF u,a,r,m`
  if (!authorized) return denyAttempt()
  const [locked] = await tx.$queryRaw<{id:string}[]>`SELECT id FROM teacher_attempts WHERE id=${grant.teacherAttemptId}::uuid
    AND enrollment_id=${subject.id}::uuid AND session_key='CORE' AND state<>'INVALIDATED' FOR SHARE`
  if (!locked) return denyAttempt()
  const attempt = await tx.teacherAttempt.findUniqueOrThrow({where:{id:locked.id}})
  await allowTeacherResume(tx,access,attempt)
  const manifest = attemptManifest.parse(access.manifest.payload)
  const host = grant.seat === 'HOST' && manifest.scenario === 'A' && attempt.wave === 'SINGLE'
  const observer = ['FIRST_OBSERVER','SECOND_OBSERVER'].includes(grant.seat) && manifest.scenario === 'C' && ['T2','T3'].includes(attempt.wave)
  const mentor = grant.seat === 'COACH' && manifest.scenario === 'C' && ['T2','T3'].includes(attempt.wave)
  if ((!host && !observer && !mentor) || manifest.manifestId !== attempt.manifestId) return denyAttempt()
  const catalog = provider(manifest.scenario)
  const material = catalog.humanMaterials?.find(item=>item.itemId===grant.itemId && item.sourceType===grant.sourceType)
  if (!material || material.contentHash !== grant.contentHash || catalog.bankHash !== manifest.bankHash || catalog.bankId !== manifest.bankId) return denyAttempt()
  const published = z.object({moduleBindings:z.array(z.object({moduleId:z.string(),itemIds:z.array(z.string()),kind:z.string()}))}).parse(access.manifest.payload)
  if (!attempt.moduleOrder.includes(material.moduleId) || !published.moduleBindings.some(
    b=>b.kind==='HUMAN_EVIDENCE' && b.moduleId===material.moduleId && b.itemIds.includes(material.itemId))) return denyAttempt()
  const consent = mentor ? await tx.teacherMentorObservationDecision.findFirst({where:{assignmentId:grant.id},orderBy:{revision:'desc'}}) : null
  if (mentor && !consent?.allowed) return denyAttempt()
  const actor = currentAuthor(account.userId)
  const slot = {studyId:attempt.studyId,teacherAttemptId:attempt.id,attemptEpoch:attempt.attemptEpoch,
    subjectId:access.enrollment.participantPseudonym,subjectUserId:access.actorId,itemId:material.itemId,
    sourceType:material.sourceType,observationUnitId:grant.observationUnitId,contentHash:material.contentHash}
  const projection = material.project(actor,slot,{...slot,actorId:actor,role:host?'INTERVIEW_HOST':'OBSERVATION_AUTHOR',...(consent?{coachGrantId:consent.id}:{})})
  if (!('fields' in projection)) return denyAttempt()
  const observationRubric = observer || mentor ? z.array(z.object({dimensionId:z.string(),label:z.string(),
    anchors:z.record(z.string(),z.string())})).length(4).parse('rubric' in projection ? projection.rubric : undefined) : null
  return {grant,access,attempt,slot,projection,observationRubric,actor,consent}
}

export async function listEvidenceAssignments(db:PrismaClient, account:Account, rawCursor:unknown, provider:DeliveryProvider) {
  const items:{assignmentId:string;itemId:string;sourceType:string}[] = []
  let after=z.uuid().optional().parse(rawCursor)?.toLowerCase()
  // Candidate IDs are never sent to the client until the same grant and subject checks as the form pass.
  while (items.length<=20) {
    const batch = await db.teacherEvidenceAuthorAssignment.findMany({
      where:{actorUserId:account.userId,revokedAt:null,...(after?{id:{gt:after}}:{}),
        attempt:{state:{not:'INVALIDATED'},enrollment:{withdrawnAt:null,...(account.projectId?{projectId:account.projectId}:{})}}},
      select:{id:true},orderBy:{id:'asc'},take:21,
    })
    for (const candidate of batch) {
      try {
        const item=await db.$transaction(async tx=>{
          const {grant,access}=await loadAuthorSlot(tx,account,{operation:'form',assignmentId:candidate.id},undefined,provider)
          await verifyAttemptExpiry(tx,access)
          return {assignmentId:grant.id,itemId:grant.itemId,sourceType:grant.sourceType}
        })
        items.push(item)
        if (items.length===21) break
      } catch (error) {
        if (!(error instanceof StudyCommandError) || ![403,409].includes(error.status)) throw error
      }
    }
    if (batch.length<21) break
    after=batch[batch.length-1].id
  }
  return {revision:1,data:{items:items.slice(0,20),nextCursor:items.length>20?items[19].assignmentId:null}}
}

export async function assignedEvidenceCommand(db:PrismaClient,account:Account,action:Action,raw:unknown,provider:DeliveryProvider,key?:string,matchRevision?:number) {
  const input = action.operation==='create' ? evidenceCreate.parse(raw) : undefined
  const seal = action.operation==='seal' ? evidenceSeal.parse(raw) : undefined
  const writing = !!(input || seal)
  const commandKey = writing ? z.uuid().parse(key).toLowerCase() : undefined
  return db.$transaction(async tx=>{
    // Study administration uses the same actor/key ledger. Lock the command before either route can lock the study.
    if (writing) {
      const lock = canonicalHash([account.userId,commandKey])
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${lock},0))`
    }
    const {grant,access,attempt,slot,projection,observationRubric,actor,consent} = await loadAuthorSlot(tx,account,action,input,provider)
    const row = await tx.teacherEvidenceArtifact.findUnique({where:{teacherAttemptId_itemId_observationUnitId_authorRef:{
      teacherAttemptId:attempt.id,itemId:slot.itemId,observationUnitId:slot.observationUnitId,authorRef:actor}}})
    if ((row && (row.authorAssignmentId !== grant.id || row.contentHash !== slot.contentHash || row.sourceType !== slot.sourceType)) ||
        ('artifactId' in action && row?.id !== action.artifactId)) return denyAttempt()
    const secret = await withdrawalKey(tx,access.enrollment.projectId)
    const verify = async()=>{
      await verifyAttemptExpiry(tx,access)
      const [live] = await tx.$queryRaw<{ok:boolean}[]>`SELECT g.valid_from<=clock_timestamp() AND g.valid_until>clock_timestamp()
        AND (u.expires_at IS NULL OR u.expires_at>clock_timestamp()) AS ok
        FROM teacher_evidence_author_assignments g JOIN users u ON u.id=g.actor_user_id WHERE g.id=${grant.id}::uuid`
      if (!live?.ok) return denyAttempt()
    }
    if (action.operation==='form' || action.operation==='read') {
      const saved = row ? observationPayload.parse(decryptField(row.payloadCipher)) : null
      const evidence = row && saved ? evidenceResult(secret,row,saved) : null
      await verify()
      if (action.operation==='read') return evidence!
      return {revision:row?.revision??1,data:{assignmentId:grant.id,attemptId:attempt.id,itemId:slot.itemId,sourceType:slot.sourceType,
        observationUnitId:slot.observationUnitId,material:projection,...(observationRubric ? observationFormFields(observationRubric) : {}),observation:evidence?.data??null,
        observedAt:saved?.observedAt??null,durationMinutes:saved?.durationMinutes??null}}
    }
    const requestHash = fingerprint(secret,'teacher-assigned-evidence-command-v1',canonicalHash({
      action,assignmentId:grant.id,...(consent?{mentorConsentId:consent.id}:{}),input:input??seal,...(matchRevision===undefined?{}:{matchRevision}),
    }))
    const result = await writeTeacherEvidence(tx,{actorId:account.userId,key:commandKey!,studyId:attempt.studyId,requestHash,secret,row,
      input,seal,matchRevision,identity:{id:row?.id??randomUUID(),teacherAttemptId:attempt.id,itemId:slot.itemId,
        authorRef:actor,authorAssignmentId:grant.id,mentorConsentId:row?.mentorConsentId??consent?.id??null,contentHash:slot.contentHash,sourceType:slot.sourceType,observationUnitId:slot.observationUnitId},
      validate:(payload,sealing)=>{
        if (observationRubric) {
          validateObservationFields(payload,observationRubric.map(d=>d.dimensionId),sealing)
          return
        }
        const fields = new Set(payload.fields.map(f=>f.fieldId))
        if (fields.size!==payload.fields.length || [...fields].some(id=>!projection.fields.includes(id)) ||
            (sealing && projection.fields.some(id=>!fields.has(id)))) {
          throw new StudyCommandError(422,'INVALID_INPUT','记录字段须与本次主持任务一致，封存前请核对所有字段')
        }
      }})
    await verify()
    return result
  })
}
