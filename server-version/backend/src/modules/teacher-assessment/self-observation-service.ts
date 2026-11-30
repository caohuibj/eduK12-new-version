import { randomUUID } from 'node:crypto'
import { type PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { decryptField } from '../../utils/encryption'
import { canonicalHash } from '../assessment-runtime/canonical'
import { loadAttempt, type DeliveryProvider } from './attempt-delivery'
import { evidenceResult, writeTeacherEvidence } from './evidence-record'
import { actorProof, denyAttempt, verifyAttemptExpiry, type ActorProof } from './attempt-access'
import { assertTeacherEnrollmentNotErased, fingerprint, withdrawalKey } from './withdrawal-index'
import { evidenceCreate, evidenceSeal, observationPayload, observationFormFields, validateObservationFields } from './observation-artifact'
import { StudyCommandError } from './study-service'

type Target = { attemptId: string; artifactId?: never } | { artifactId: string; attemptId?: never }
type Operation = 'create' | 'read' | 'seal' | 'form'
const conflict = (code: string, message: string): never => { throw new StudyCommandError(409, code, message) }

export async function selfObservationCommand(db: PrismaClient, target: Target, proof: ActorProof, operation: Operation,
    raw: unknown, commandKey: string | undefined, provider: DeliveryProvider, matchRevision?: number) {
  if (!actorProof.safeParse(proof).success) return denyAttempt()
  const writing = operation === 'create' || operation === 'seal'
  const key = writing ? z.uuid().parse(commandKey).toLowerCase() : undefined
  const cursor = operation === 'form' ? z.uuid().optional().parse(raw)?.toLowerCase() : undefined
  const input = operation === 'create' ? evidenceCreate.parse(raw) : undefined
  const seal = operation === 'seal' ? evidenceSeal.parse(raw) : undefined

  return db.$transaction(async tx => {
    const lookup = target.artifactId ? await tx.teacherEvidenceArtifact.findUnique({
      where: { id: target.artifactId }, select: { teacherAttemptId: true },
    }) : undefined
    const attemptId = target.attemptId ?? lookup?.teacherAttemptId
    if (!attemptId) return denyAttempt()
    const { access, attempt, manifest } = await loadAttempt(tx, { ...proof, attemptId }, 'INCLUDE_SUBMITTED')
    const { enrollment, actorId } = access
    const [live] = await tx.$queryRaw<{id:string}[]>`SELECT id FROM teacher_attempts WHERE id=${attemptId}::uuid AND state<>'INVALIDATED' FOR SHARE`
    if (!live || manifest.scenario !== 'C' || attempt.sessionKey !== 'CORE' || !['T2','T3'].includes(attempt.wave) ||
        !attempt.moduleOrder.includes('C-PRACTICE') || !manifest.moduleBindings.some(b => b.moduleId === 'C-PRACTICE' && b.kind === 'HUMAN_EVIDENCE')) {
      return denyAttempt()
    }
    if (input && (input.itemId !== 'C-PRACTICE-SELF' || input.sourceType !== 'PRACTICE_SELF')) return denyAttempt()
    const catalog = provider('C')
    const material = catalog.humanMaterials?.find(item => item.itemId === 'C-PRACTICE-SELF' && item.sourceType === 'PRACTICE_SELF')
    const published = z.object({moduleBindings:z.array(z.object({moduleId:z.string(),itemIds:z.array(z.string())}))}).parse(access.manifest.payload)
    if (!published.moduleBindings.find(b => b.moduleId === 'C-PRACTICE')?.itemIds.includes('C-PRACTICE-SELF')) return denyAttempt()
    if (!material || catalog.bankHash !== manifest.bankHash || catalog.bankId !== manifest.bankId) {
      return conflict('MANIFEST_CONFLICT','观察量规与发布版本不一致')
    }
    const row = input ? await tx.teacherEvidenceArtifact.findUnique({ where: { teacherAttemptId_itemId_observationUnitId_authorRef: {
      teacherAttemptId: attempt.id, itemId: input.itemId, observationUnitId: input.observationUnitId, authorRef: actorId,
    } } }) : target.artifactId ? await tx.teacherEvidenceArtifact.findUnique({ where: { id: target.artifactId } }) : null
    if ((!row && !input && operation !== 'form') || (row && (row.teacherAttemptId !== attempt.id || row.authorRef !== actorId ||
        row.itemId !== material.itemId || row.sourceType !== material.sourceType || row.contentHash !== material.contentHash))) return denyAttempt()
    const observationUnitId = input?.observationUnitId ?? row?.observationUnitId ?? randomUUID()
    const slot = { studyId: attempt.studyId, teacherAttemptId: attempt.id, attemptEpoch: attempt.attemptEpoch,
      subjectId: enrollment.participantPseudonym, subjectUserId: actorId, itemId: material.itemId,
      sourceType: material.sourceType, observationUnitId, contentHash: material.contentHash }
    const projection = material.project(actorId, slot, { ...slot, actorId, role: 'PARTICIPANT' })
    if (!('rubric' in projection) || !('opportunityStatuses' in projection)) return denyAttempt()
    const secret = await withdrawalKey(tx, enrollment.projectId)
    const dimensionIds = projection.rubric.map(d => d.dimensionId)
    if (operation === 'form') {
      const own = await tx.teacherEvidenceArtifact.findMany({
        where:{teacherAttemptId:attempt.id,authorRef:actorId,itemId:material.itemId,sourceType:material.sourceType,...(cursor?{id:{gt:cursor}}:{})},
        orderBy:{id:'asc'},take:21,
      })
      const observations = own.slice(0,20).map(artifact=>{
        if (artifact.contentHash !== material.contentHash) return conflict('EVIDENCE_CONFLICT','记录量规发生变化')
        const recorded = observationPayload.parse(decryptField(artifact.payloadCipher))
        evidenceResult(secret,artifact,recorded)
        return {artifactId:artifact.id,observationUnitId:artifact.observationUnitId,state:artifact.state,revision:artifact.revision,
          observedAt:recorded.observedAt,durationMinutes:recorded.durationMinutes}
      })
      await verifyAttemptExpiry(tx,access)
      return {revision:attempt.revision,data:{itemId:material.itemId,sourceType:material.sourceType,newObservationUnitId:observationUnitId,stem:projection.stem,
        stimulus:projection.stimulus,opportunityStatuses:projection.opportunityStatuses,fieldMaxLength:2000,
        ...observationFormFields(projection.rubric),observations,nextCursor:own.length>20?own[19].id:null}}
    }
    if (operation === 'read') {
      const result = evidenceResult(secret,row!, observationPayload.parse(decryptField(row!.payloadCipher)))
      await verifyAttemptExpiry(tx, access)
      return result
    }
    await assertTeacherEnrollmentNotErased(tx, enrollment.projectId, enrollment.studyId, enrollment.existingIdentityRef, key!)
    const requestHash = fingerprint(secret, 'teacher-observation-command-v1', canonicalHash({operation, target, input: input ?? seal, ...(matchRevision === undefined ? {} : {matchRevision})}))
    const identity = {id:row?.id ?? randomUUID(),teacherAttemptId:attempt.id,itemId:material.itemId,sourceType:material.sourceType,
      observationUnitId,authorRef:actorId,authorAssignmentId:null,mentorConsentId:null,contentHash:material.contentHash}
    const result = await writeTeacherEvidence(tx,{actorId,key:key!,studyId:attempt.studyId,requestHash,secret,identity,row,input,seal,matchRevision,
      validate:(payload,seal)=>validateObservationFields(payload,dimensionIds,seal)})
    await verifyAttemptExpiry(tx,access)
    return result
  })
}
