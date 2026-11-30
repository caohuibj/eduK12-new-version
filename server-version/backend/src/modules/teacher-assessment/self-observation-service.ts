import { randomUUID } from 'node:crypto'
import { type Prisma, type PrismaClient, type TeacherEvidenceArtifact } from '@prisma/client'
import { z } from 'zod'
import { decryptField, encryptField } from '../../utils/encryption'
import { canonicalHash } from '../assessment-runtime/canonical'
import { loadAttempt, type DeliveryProvider } from './attempt-delivery'
import { databaseTime } from './attempt-start'
import { actorProof, denyAttempt, verifyAttemptExpiry, type ActorProof } from './attempt-access'
import { assertTeacherEnrollmentNotErased, fingerprint, withdrawalKey } from './withdrawal-index'
import { evidenceCreate, evidenceSeal, observationPayload, validateObservationFields, type ObservationPayload } from './observation-artifact'
import { StudyCommandError } from './study-service'

type Target = { attemptId: string; artifactId?: never } | { artifactId: string; attemptId?: never }
type Operation = 'create' | 'read' | 'seal' | 'form'
const conflict = (code: string, message: string): never => { throw new StudyCommandError(409, code, message) }

function sourceHash(secret: Buffer, row: Pick<TeacherEvidenceArtifact,'id'|'teacherAttemptId'|'itemId'|'sourceType'|'observationUnitId'|'authorRef'|'contentHash'>, payload: ObservationPayload) {
  return fingerprint(secret, 'teacher-observation-source-v1', canonicalHash({ artifactId: row.id, attemptId: row.teacherAttemptId, itemId: row.itemId, sourceType: row.sourceType,
    observationUnitId: row.observationUnitId, authorRef: row.authorRef, contentHash: row.contentHash, payload }))
}

function resultFor(secret: Buffer, row: TeacherEvidenceArtifact, payload: ObservationPayload) {
  if (row.sourceHash !== sourceHash(secret, row, payload)) return conflict('EVIDENCE_CONFLICT','观察记录未通过原文核对')
  return { revision: row.revision, data: { artifactId: row.id, itemId: row.itemId, sourceType: row.sourceType,
    observationUnitId: row.observationUnitId, revision: row.revision, state: row.state, sourceHash: row.sourceHash, fields: payload.fields } }
}

// The caller passes a trusted database UTC clock reading under the attempt and author locks.
export async function sealTeacherObservation(tx: Prisma.TransactionClient, id: string, revision: number, observedAt: string, databaseAt: string) {
  const millis = Date.parse(observedAt)
  const subMillis = observedAt.match(/\.(\d+)/)?.[1].slice(3) ?? ''
  const micros = Number(subMillis.slice(0,3).padEnd(3,'0')) + (/[1-9]/.test(subMillis.slice(3)) ? 1 : 0)
  const [clock] = await tx.$queryRaw<{elapsed:boolean}[]>`SELECT extract(epoch FROM ${databaseAt}::timestamptz)*1000000 >=
    ${millis}::bigint*1000 + ${micros}::int AS elapsed`
  if (!clock.elapsed) throw new StudyCommandError(422,'INVALID_INPUT','尚未发生的课堂观察不能封存')
  // Passing the same six-digit clock reading as text keeps PostgreSQL precision on the write.
  const changed = await tx.$executeRaw`UPDATE teacher_evidence_artifacts SET state='SEALED', revision=revision+1, sealed_at=${databaseAt}::timestamptz
    WHERE id=${id}::uuid AND revision=${revision} AND state='DRAFT'`
  if (!changed) return conflict('REVISION_CONFLICT','观察记录版本已更新')
  return tx.teacherEvidenceArtifact.findUniqueOrThrow({where:{id}})
}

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
        resultFor(secret,artifact,recorded)
        return {artifactId:artifact.id,observationUnitId:artifact.observationUnitId,state:artifact.state,revision:artifact.revision,
          observedAt:recorded.observedAt,durationMinutes:recorded.durationMinutes}
      })
      await verifyAttemptExpiry(tx,access)
      return {revision:attempt.revision,data:{itemId:material.itemId,sourceType:material.sourceType,newObservationUnitId:observationUnitId,stem:projection.stem,
        stimulus:projection.stimulus,opportunityStatuses:projection.opportunityStatuses,fieldMaxLength:2000,
        contextFields:['lessonPseudonym','context'],dimensions:projection.rubric.map(d=>({...d,fields:{
          opportunityStatus:d.dimensionId+'.opportunityStatus',evidenceText:d.dimensionId+'.evidenceText',
          proposedAnchor:d.dimensionId+'.proposedAnchor',nextStep:d.dimensionId+'.nextStep',
        }})),observations,nextCursor:own.length>20?own[19].id:null}}
    }
    if (operation === 'read') {
      const result = resultFor(secret,row!, observationPayload.parse(decryptField(row!.payloadCipher)))
      await verifyAttemptExpiry(tx, access)
      return result
    }
    await assertTeacherEnrollmentNotErased(tx, enrollment.projectId, enrollment.studyId, enrollment.existingIdentityRef, key!)
    const requestHash = fingerprint(secret, 'teacher-observation-command-v1', canonicalHash({operation, target, input: input ?? seal, ...(matchRevision === undefined ? {} : {matchRevision})}))
    const prior = await tx.teacherStudyCommand.findUnique({ where: { actorId_idempotencyKey: { actorId, idempotencyKey: key! } } })
    if (prior) {
      if (prior.studyId !== attempt.studyId || prior.requestHash !== requestHash) return conflict('IDEMPOTENCY_CONFLICT','请求键已用于其他操作')
      const saved = z.object({ protectedResult: z.string() }).parse(prior.result)
      await verifyAttemptExpiry(tx, access)
      return decryptField<ReturnType<typeof resultFor>>(saved.protectedResult)
    }
    const currentRevision = row?.revision ?? 0
    if ((input ?? seal)!.expectedRevision !== currentRevision || (matchRevision !== undefined && matchRevision !== currentRevision)) {
      throw new StudyCommandError(409,'REVISION_CONFLICT','观察记录版本已更新',[{path:'expectedRevision',currentRevision}])
    }
    if (row?.state === 'SEALED') return conflict('STAGE_LOCKED','观察记录已封存')
    const identity = { id: row?.id ?? randomUUID(), teacherAttemptId: attempt.id, observationUnitId, itemId: material.itemId,
      contentHash: material.contentHash, sourceType: material.sourceType, authorRef: actorId }
    const payload = input ? observationPayload.parse({ observedAt: input.observedAt, durationMinutes: input.durationMinutes, fields: input.fields }) :
      observationPayload.parse(decryptField(row!.payloadCipher))
    validateObservationFields(payload, dimensionIds, Boolean(seal))
    const hash = sourceHash(secret, identity, payload)
    if (seal && row?.sourceHash !== hash) return conflict('EVIDENCE_CONFLICT','观察记录未通过原文核对')
    let saved: TeacherEvidenceArtifact
    if (!row) {
      saved = await tx.teacherEvidenceArtifact.create({ data: { ...identity, sourceHash: hash, payloadCipher: encryptField(payload), state:'DRAFT', revision:1 } })
    } else if (seal) {
      saved = await sealTeacherObservation(tx,row.id,row.revision,payload.observedAt,await databaseTime(tx))
    } else {
      saved = await tx.teacherEvidenceArtifact.update({where:{id:row.id,revision:row.revision,state:'DRAFT'},
        data:{sourceHash:hash,payloadCipher:encryptField(payload),revision:{increment:1}}})
    }
    const result = resultFor(secret, saved, payload)
    await tx.teacherStudyCommand.create({ data:{id:randomUUID(),actorId,idempotencyKey:key!,studyId:attempt.studyId,requestHash,
      result:{protectedResult:encryptField(result)}} })
    await verifyAttemptExpiry(tx, access)
    return result
  })
}
