import { randomUUID } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import { decryptUnifiedRuntimePayload } from '../assessment-runtime/security'
import { parseCanonicalUnitResultEnvelope } from '../assessment-runtime/unit-result'
import { verifyAttemptExpiry, type ActorProof } from './attempt-access'
import { loadAttempt } from './attempt-delivery'
import { participantManifest } from './attempt-plan'
import { allowTeacherResume } from './attempt-start'
import { acceptedModuleReceipts } from './module-receipts'
import { nativeIdentitySelect, verifyNativeChild } from './native-host'
import { StudyCommandError } from './study-service'
import { assertTeacherEnrollmentNotErased } from './withdrawal-index'

const nativeReceipt = z.object({ protocol: z.literal('SITUATIONAL_NATIVE_V1'), attemptId: z.string().min(1),
  submissionId: z.uuid().transform(id => id.toLowerCase()), payloadHash: z.string().regex(/^[a-f0-9]{64}$/) }).strict()
const finalizeInput = z.object({ receiptRefs: z.array(nativeReceipt), finalizeIncomplete: z.boolean(), expectedRevision: z.number().int().positive() }).strict()
const conflict = (code: string, message: string): never => { throw new StudyCommandError(409, code, message) }
const invalidReceipt = (): never => conflict('NATIVE_RECEIPT_CONFLICT', '回执与本访次已封存的原生结果不一致')

// The frozen parent FINAL requires the full receipt set, including after a browser/device change.
export async function readTeacherReceipts(db: PrismaClient, request: ActorProof & {attemptId:string}) {
  return db.$transaction(async tx => {
    const {access,attempt,manifest} = await loadAttempt(tx,request,'INCLUDE_SUBMITTED')
    const accepted = await acceptedModuleReceipts(tx,attempt)
    const children = await tx.situationalAttempt.findMany({where:{teacherAttemptId:attempt.id,attemptEpoch:attempt.attemptEpoch,status:'COMPLETED'},select:nativeIdentitySelect})
    const byId = new Map(children.map(child=>[child.id,child]))
    const receiptRefs = participantManifest(manifest,attempt.moduleOrder).moduleBindings.flatMap(binding=>{
      const receipt=accepted.get(binding.moduleId)
      if (!receipt) return []
      const child=byId.get(receipt.nativeAttemptId)
      if (!child) return invalidReceipt()
      verifyNativeChild(child,attempt,access.enrollment.participantPseudonym,binding)
      return [{protocol:'SITUATIONAL_NATIVE_V1' as const,attemptId:child.id,submissionId:receipt.nativeSubmissionId,payloadHash:receipt.nativePayloadHash}]
    })
    if (receiptRefs.length!==accepted.size || receiptRefs.length!==children.length) return invalidReceipt()
    if (access.study.status==='CLOSED') await allowTeacherResume(tx,access,attempt)
    await verifyAttemptExpiry(tx,access)
    return {revision:attempt.revision,data:{attemptId:attempt.id,receiptRefs}}
  })
}

export async function finalizeTeacherAttempt(db: PrismaClient, request: ActorProof & {attemptId: string; key: string; matchRevision?: number}, body: unknown) {
  const input = finalizeInput.parse(body), key = z.uuid().parse(request.key).toLowerCase()
  if (request.matchRevision !== undefined && request.matchRevision !== input.expectedRevision) return conflict('REVISION_CONFLICT', '预期版本与请求头不一致')
  const refs = new Map(input.receiptRefs.map(receipt => [receipt.attemptId, receipt]))
  if (refs.size !== input.receiptRefs.length) return invalidReceipt()
  const requestHash = canonicalHash({ operation: 'finalizeAttempt', attemptId: request.attemptId, ...input,
    receiptRefs: [...refs.values()].sort((a,b) => a.attemptId.localeCompare(b.attemptId)) })
  return db.$transaction(async tx => {
    const { access, attempt, manifest } = await loadAttempt(tx, request, 'INCLUDE_SUBMITTED')
    const { actorId, enrollment } = access
    await assertTeacherEnrollmentNotErased(tx, enrollment.projectId, enrollment.studyId, enrollment.existingIdentityRef, key)
    const [parent] = await tx.$queryRaw<{id:string}[]>`SELECT id FROM teacher_attempts WHERE id=${attempt.id}::uuid AND revision=${attempt.revision} FOR UPDATE`
    if (!parent) return conflict('REVISION_CONFLICT', '请读取本访次的最新状态')
    const previous = await tx.teacherStudyCommand.findUnique({ where: { actorId_idempotencyKey: {actorId, idempotencyKey: key} } })
    if (previous && previous.requestHash !== requestHash) return conflict('IDEMPOTENCY_CONFLICT', '请求键已用于另一操作')
    const job = await tx.teacherReportJob.findUnique({ where: { teacherAttemptId: attempt.id } })
    let result: {revision: number; data: {attemptId: string; state: 'SUBMITTED'; reportJobId: string}}
    if (job || attempt.submittedAt || previous) {
      if (!job || !attempt.submittedAt || job.snapshotHash !== attempt.snapshotHash || canonicalHash(job.snapshot) !== job.snapshotHash) return invalidReceipt()
      if (job.finalizeRequestHash !== requestHash) return conflict('ATTEMPT_FINALIZED', '本访次已经封存')
      result = { revision: job.submittedRevision, data: { attemptId: attempt.id, state: 'SUBMITTED', reportJobId: job.id } }
    } else {
      if (attempt.revision !== input.expectedRevision) throw new StudyCommandError(409, 'REVISION_CONFLICT', '请读取本访次的最新状态', [{path:'expectedRevision',currentRevision:attempt.revision}])
      const accepted = await acceptedModuleReceipts(tx, attempt)
      if (accepted.size !== refs.size) return invalidReceipt()
      const children = await tx.situationalAttempt.findMany({ where: {teacherAttemptId: attempt.id, attemptEpoch: attempt.attemptEpoch},
        select: {...nativeIdentitySelect, scoringVersion:true, scorerKey:true, canonicalResultEncrypted:true} })
      const byModule = new Map(children.map(child => [child.teacherModuleId, child]))
      const assigned = participantManifest(manifest, attempt.moduleOrder).moduleBindings
      const modules = assigned.map(binding => {
        const { moduleId } = binding, child = byModule.get(moduleId), acceptedReceipt = accepted.get(moduleId)
        if (child) {
          verifyNativeChild(child, attempt, enrollment.participantPseudonym, binding)
          if (!['IN_PROGRESS','COMPLETED'].includes(child.status)) return invalidReceipt()
        }
        if ((child?.status === 'COMPLETED') !== Boolean(acceptedReceipt)) return invalidReceipt()
        const slot = { moduleId, kind: binding.kind, nativeAttemptId: child?.id ?? null }
        if (!acceptedReceipt) return { ...slot, state: binding.kind === 'HUMAN_EVIDENCE' ? 'HUMAN_PENDING' : child ? 'IN_PROGRESS' : 'NOT_REACHED', receipt: null }
        const ref = refs.get(acceptedReceipt.nativeAttemptId)
        if (!ref || !child?.canonicalResultEncrypted || child.id !== ref.attemptId || ref.submissionId !== acceptedReceipt.nativeSubmissionId || ref.payloadHash !== acceptedReceipt.nativePayloadHash) return invalidReceipt()
        let verified
        try { verified = parseCanonicalUnitResultEnvelope(decryptUnifiedRuntimePayload(child.canonicalResultEncrypted)) }
        catch { return invalidReceipt() }
        const { core, persistenceProvenance } = verified
        if (core.unitType !== 'SITUATIONAL' || core.instrumentKey !== binding.instrumentKey || core.instrumentVersion !== binding.instrumentVersion ||
          core.sourceDefinitionHash !== binding.definitionHash || core.compiledRuntimeHash !== binding.compiledRuntimeHash || core.scorerKey !== child.scorerKey ||
          core.scorerVersion !== child.scoringVersion || persistenceProvenance.sourceType !== 'SITUATIONAL_ATTEMPT' ||
          persistenceProvenance.sourceAttemptId !== child.id || persistenceProvenance.sourceSubmissionId !== ref.submissionId) return invalidReceipt()
        return { ...slot, state: 'SUBMITTED', receipt: { ...ref, definitionHash: child.definitionHash, compiledRuntimeHash: child.compiledRuntimeHash,
          scoringVersion: child.scoringVersion, canonicalResultHash: verified.resultHash } }
      })
      if (modules.filter(slot => slot.receipt).length !== accepted.size || modules.filter(slot => slot.nativeAttemptId).length !== children.length) return invalidReceipt()
      const incomplete = modules.some(slot => slot.kind === 'PARTICIPANT_RUNTIME' && !slot.receipt)
      if (incomplete && !input.finalizeIncomplete) return conflict('MODULES_PENDING', '仍有在线模块待交卷，可继续作答或选择结束未完成的访次')
      const snapshot = { version: 1, attemptId: attempt.id, attemptEpoch: attempt.attemptEpoch, manifestId: attempt.manifestId,
        manifestHash: access.manifest.manifestHash, wave: attempt.wave, incomplete, modules,
        ...(attempt.sessionKey==='CORE'?{}:{sessionKey:attempt.sessionKey,coreAttemptId:attempt.coreAttemptId,t1NativeId:attempt.t1NativeId}) }
      const snapshotHash = canonicalHash(snapshot), reportJobId = randomUUID(), revision = attempt.revision + 1
      await tx.teacherAttempt.update({ where: { id: attempt.id, revision: attempt.revision, submittedAt: null },
        data: { revision, state:'SUBMITTED', reportState:'PENDING', submittedAt: new Date(), snapshotHash } })
      await tx.teacherReportJob.create({ data: { id: reportJobId, teacherAttemptId: attempt.id, submittedRevision: revision, snapshot, snapshotHash, finalizeRequestHash: requestHash } })
      result = { revision, data: {attemptId: attempt.id, state: 'SUBMITTED', reportJobId} }
    }
    if (!previous) await tx.teacherStudyCommand.create({ data: {id: randomUUID(), studyId: enrollment.studyId, actorId, idempotencyKey: key, requestHash, result} })
    if (access.study.status === 'CLOSED') await allowTeacherResume(tx, access, attempt)
    await verifyAttemptExpiry(tx, access)
    return result
  })
}
