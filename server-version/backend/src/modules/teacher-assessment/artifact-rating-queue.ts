import { type Prisma, type PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { decryptField } from '../../utils/encryption'
import { canonicalHash } from '../assessment-runtime/canonical'
import { denyAttempt } from './attempt-access'
import { lockRatingAuthority, type RatingAccount } from './artifact-rating-access'
import type { DeliveryProvider } from './attempt-delivery'
import { attemptManifest } from './attempt-plan'
import { evidenceResult } from './evidence-record'
import { readRatingMarks, submittedArtifactRatings, submittedSeat } from './artifact-rating-marks'
import { observationPayload } from './observation-artifact'
import { bindTeacherRatingWork, resolveTeacherRatings, type TeacherMark } from './rating'
import { StudyCommandError } from './study-service'
import { fingerprint, withdrawalKey } from './withdrawal-index'

type Tx = Prisma.TransactionClient
const role = z.enum(['FIRST','SECOND','ADJUDICATOR'])
const allowedFields:Record<string,readonly string[]> = {
  INTERVIEW_LOG:['answerEvidence','probeEvidence'],
  MICROTEACH_LOG:['preparationEvidence','teachingObservation','learnerScriptResponses','revisionEvidence'],
}

type RatingTarget={ratingId:string;command?:true}|{assignmentId:string}
export async function lockArtifactRatingSlot(tx:Tx,account:RatingAccount,target:RatingTarget,provider:DeliveryProvider) {
  const requested='ratingId' in target?{OR:[{id:target.ratingId},{ratings:{some:{id:target.ratingId}}}]}:{id:target.assignmentId}
  const grant = await tx.teacherArtifactRatingAssignment.findFirst({
    where:{...requested,actorUserId:account.userId,revokedAt:null},
    include:{artifact:{include:{attempt:{select:{enrollment:{select:{id:true,existingIdentityRef:true,projectId:true}}}}}}},
  })
  if (!grant) return denyAttempt()
  const subject = grant.artifact.attempt.enrollment
  const {access,verify} = await lockRatingAuthority(tx,account,subject,grant.id,'REVIEWER')
  const latest=await tx.teacherArtifactRating.findFirst({where:{assignmentId:grant.id},orderBy:{generation:'desc'}})
  const ratingId=latest?.id??grant.id
  const superseded='ratingId' in target && target.ratingId!==ratingId
  const historicalCommand=superseded && 'command' in target && target.command
  if (superseded && !historicalCommand) throw new StudyCommandError(409,'RATING_SUPERSEDED','评分已有新版本，请重新打开队列')
  const [current] = await tx.$queryRaw<{id:string}[]>`SELECT a.id FROM teacher_attempts a
    JOIN teacher_evidence_artifacts ev ON ev.teacher_attempt_id=a.id
    WHERE a.enrollment_id=${subject.id}::uuid AND a.session_key='CORE' AND a.wave='SINGLE' AND a.state<>'INVALIDATED'
      AND ev.id=${grant.artifactId}::uuid AND ev.state='SEALED' AND ev.source_hash=${grant.sourceHash} FOR SHARE OF a,ev`
  if (!current) return denyAttempt()
  const artifact = grant.artifact
  const seat = role.parse(grant.seat)
  const actor = 'survey-user:'+account.userId
  if (!allowedFields[artifact.sourceType] || (actor===artifact.authorRef && !(artifact.sourceType==='INTERVIEW_LOG' && seat==='FIRST'))) return denyAttempt()
  const attempt = await tx.teacherAttempt.findUniqueOrThrow({where:{id:current.id}})
  const manifest = attemptManifest.parse(access.manifest.payload)
  if (manifest.scenario!=='A' || manifest.manifestId!==attempt.manifestId) return denyAttempt()
  const catalog = provider(manifest.scenario)
  const material = catalog.humanMaterials?.find(m=>m.itemId===artifact.itemId && m.sourceType===artifact.sourceType)
  const published = z.object({moduleBindings:z.array(z.object({moduleId:z.string(),kind:z.string(),itemIds:z.array(z.string())}))}).parse(access.manifest.payload)
  if (!material || catalog.bankHash!==manifest.bankHash || catalog.bankId!==manifest.bankId || material.contentHash!==artifact.contentHash ||
      !attempt.moduleOrder.includes(material.moduleId) || !published.moduleBindings.some(b=>b.kind==='HUMAN_EVIDENCE' &&
        b.moduleId===material.moduleId && b.itemIds.includes(material.itemId))) return denyAttempt()
  const slot = {studyId:attempt.studyId,teacherAttemptId:attempt.id,attemptEpoch:attempt.attemptEpoch,
    subjectId:access.enrollment.participantPseudonym,subjectUserId:access.actorId,itemId:material.itemId,
    sourceType:material.sourceType,observationUnitId:artifact.observationUnitId,contentHash:material.contentHash}
  const projection = material.project(actor,slot,{...slot,actorId:actor,role:'RATER'})
  if (!('rubric' in projection)) return denyAttempt()
  const payload = observationPayload.parse(decryptField(artifact.payloadCipher))
  const secret = await withdrawalKey(tx,subject.projectId)
  const original = evidenceResult(secret,artifact,payload)
  // Administration notes describe how the interview ran. Only literal scorable evidence enters the reviewer's work.
  const fields = Object.fromEntries(payload.fields.filter(f=>allowedFields[artifact.sourceType].includes(f.fieldId)).map(f=>[f.fieldId,f.text]))
  const source = {sourceKind:'EVIDENCE_ARTIFACT' as const,sourceRef:artifact.id,sourceHash:artifact.sourceHash,fields}
  const work = bindTeacherRatingWork({workRef:artifact.id,itemId:artifact.itemId,scenario:'A',rubricVersion:'1.0.0',
    rubricHash:canonicalHash(projection.rubric),dimensions:projection.rubric.map(d=>({dimensionId:d.dimensionId,
      allowedNullReasons:['NO_RESPONSE','TECHNICAL_FAILURE','NO_OPPORTUNITY','INSUFFICIENT_EVIDENCE']})),sources:[source]})
  let independentReviews:{dimensions:Record<string,Omit<TeacherMark,'score'>>;evidenceSummary?:string}[]|undefined
  if (seat==='ADJUDICATOR' && !historicalCommand) {
    const originals=(await submittedArtifactRatings(tx,artifact.id)).filter(r=>r.assignment.seat!=='ADJUDICATOR').map(submittedSeat)
    if (resolveTeacherRatings(work,originals).state!=='ADJUDICATION_PENDING') return denyAttempt()
    // Only the independent reviewers' frozen reasons and supporting quotes are available to the third reviewer.
    const blindOrder=(raterId:string)=>fingerprint(secret,'teacher-adjudication-reason-order',canonicalHash([artifact.id,raterId]))
    independentReviews=originals.sort((a,b)=>blindOrder(a.raterId).localeCompare(blindOrder(b.raterId))).map(row=>({
      evidenceSummary:row.evidenceSummary,dimensions:Object.fromEntries(Object.entries(row.dimensions).map(([id,mark])=>[
        id,{comment:mark.comment,evidenceSpans:mark.evidenceSpans,nullReason:mark.nullReason,
          ...(mark.absentEvidenceReason?{absentEvidenceReason:mark.absentEvidenceReason}:{})},
      ])),
    }))
  }
  const item = {ratingId,itemId:artifact.itemId,taskTitle:artifact.sourceType==='INTERVIEW_LOG'?'结构化面试':'微格教学',
    rubricVersion:work.rubricVersion,responseSnapshotHash:work.responseSnapshotHash,evidenceSourceRefs:[artifact.id],assignmentRole:seat}
  await verify()
  const evidence = {...original,data:{...original.data,fields:payload.fields.filter(f=>Object.prototype.hasOwnProperty.call(fields,f.fieldId))}}
  return {item,material:projection,sources:work.sources,evidence,work,verify,secret,assignmentId:grant.id,latest,superseded,studyId:attempt.studyId,independentReviews}
}

export async function readArtifactRatingWork(db:PrismaClient,account:RatingAccount,ratingId:string,provider:DeliveryProvider) {
  return db.$transaction(async tx=>{
    const {item,material,sources,work,verify,independentReviews,latest:row}=await lockArtifactRatingSlot(tx,account,{ratingId},provider)
    const ownRating={state:row?.state??'DRAFT',...readRatingMarks(row,work.responseSnapshotHash)}
    await verify()
    return {revision:row?.revision??1,data:{item,material,sources,ownRating,...(independentReviews?{independentReviews}:{})}}
  })
}

export async function readRaterEvidence(db:PrismaClient,account:RatingAccount,artifactId:string,provider:DeliveryProvider) {
  return db.$transaction(async tx=>{
    const grant = await tx.teacherArtifactRatingAssignment.findUnique({where:{artifactId_actorUserId:{artifactId,actorUserId:account.userId}},select:{id:true}})
    if (!grant) return denyAttempt()
    return (await lockArtifactRatingSlot(tx,account,{assignmentId:grant.id},provider)).evidence
  })
}

export async function listArtifactRatingQueue(db:PrismaClient,account:RatingAccount,rawCursor:unknown,provider:DeliveryProvider) {
  const cursor = z.uuid().optional().parse(rawCursor)?.toLowerCase()
  let after = cursor
  let pageEnd:string|null=null
  const items:Awaited<ReturnType<typeof lockArtifactRatingSlot>>['item'][] = []
  // UUIDs are independently generated per seat and have no relation to the order in which the participant was seen.
  while (items.length<21) {
    const candidates = await db.teacherArtifactRatingAssignment.findMany({where:{actorUserId:account.userId,revokedAt:null,
      ...(after?{id:{gt:after}}:{}),artifact:{state:'SEALED',attempt:{state:{not:'INVALIDATED'},enrollment:{withdrawnAt:null,
        ...(account.projectId?{projectId:account.projectId}:{})}}}},select:{id:true},orderBy:{id:'asc'},take:21})
    for (const candidate of candidates) {
      try {
        const {item} = await db.$transaction(tx=>lockArtifactRatingSlot(tx,account,{assignmentId:candidate.id},provider))
        items.push(item)
        if (items.length===20) pageEnd=candidate.id
        if (items.length===21) break
      } catch (error) {
        if (!(error instanceof StudyCommandError) || error.status!==403) throw error
      }
    }
    if (candidates.length<21) break
    after=candidates[candidates.length-1].id
  }
  if (!items.length) {
    if (!cursor) return denyAttempt()
    // An empty final page still requires a live reviewer assignment.
    await db.$transaction(tx=>lockArtifactRatingSlot(tx,account,{assignmentId:cursor},provider))
  }
  return {revision:1,data:{items:items.slice(0,20),nextCursor:items.length>20?pageEnd:null}}
}
