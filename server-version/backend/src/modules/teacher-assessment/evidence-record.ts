import {randomUUID} from 'node:crypto'
import {type Prisma, type TeacherEvidenceArtifact} from '@prisma/client'
import { z } from 'zod'
import { decryptField, encryptField } from '../../utils/encryption'
import { canonicalHash } from '../assessment-runtime/canonical'
import { databaseTime } from './attempt-start'
import { fingerprint } from './withdrawal-index'
import { evidenceCreate, evidenceSeal, observationPayload, type ObservationPayload } from './observation-artifact'
import { StudyCommandError } from './study-service'

type EvidenceIdentity = Pick<TeacherEvidenceArtifact,'id'|'teacherAttemptId'|'itemId'|'sourceType'|'observationUnitId'|'authorRef'|'contentHash'|'authorAssignmentId'|'mentorConsentId'>
const conflict = (code:string, message:string):never => {throw new StudyCommandError(409,code,message)}

function sourceHash(secret: Buffer, row: EvidenceIdentity, payload: ObservationPayload) {
  return fingerprint(secret, 'teacher-observation-source-v1', canonicalHash({ artifactId: row.id, attemptId: row.teacherAttemptId, itemId: row.itemId, sourceType: row.sourceType,
    observationUnitId: row.observationUnitId, authorRef: row.authorRef, contentHash: row.contentHash, ...(row.authorAssignmentId ? { authorAssignmentId:row.authorAssignmentId } : {}), ...(row.mentorConsentId ? {mentorConsentId:row.mentorConsentId} : {}), payload }))
}

export function evidenceResult(secret: Buffer, row: TeacherEvidenceArtifact, payload: ObservationPayload) {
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

export async function writeTeacherEvidence(tx: Prisma.TransactionClient, options: {
  actorId:string; key:string; studyId:string; requestHash:string; secret:Buffer; identity:EvidenceIdentity
  row:TeacherEvidenceArtifact|null; input?:z.infer<typeof evidenceCreate>; seal?:z.infer<typeof evidenceSeal>; matchRevision?:number
  validate:(payload:ObservationPayload,seal:boolean)=>void
}) {
  const {actorId,key,studyId,requestHash,secret,identity,row,input,seal,matchRevision,validate} = options
  const prior = await tx.teacherStudyCommand.findUnique({ where: { actorId_idempotencyKey: { actorId, idempotencyKey: key } } })
  if (prior) {
    if (prior.studyId !== studyId || prior.requestHash !== requestHash) return conflict('IDEMPOTENCY_CONFLICT','请求键已用于其他操作')
    const saved = z.object({ protectedResult: z.string() }).parse(prior.result)
    return decryptField<ReturnType<typeof evidenceResult>>(saved.protectedResult)
  }
  const currentRevision = row?.revision ?? 0
  if ((input ?? seal)!.expectedRevision !== currentRevision || (matchRevision !== undefined && matchRevision !== currentRevision)) {
    throw new StudyCommandError(409,'REVISION_CONFLICT','观察记录版本已更新',[{path:'expectedRevision',currentRevision}])
  }
  if (row?.state === 'SEALED') return conflict('STAGE_LOCKED','观察记录已封存')
  const payload = input ? observationPayload.parse({ observedAt: input.observedAt, durationMinutes: input.durationMinutes, fields: input.fields }) :
    observationPayload.parse(decryptField(row!.payloadCipher))
  validate(payload, Boolean(seal))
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
  const result = evidenceResult(secret, saved, payload)
  await tx.teacherStudyCommand.create({ data:{id:randomUUID(),actorId,idempotencyKey:key,studyId,evidenceArtifactId:saved.id,requestHash,
    result:{protectedResult:encryptField(result)}} })
  return result
}
