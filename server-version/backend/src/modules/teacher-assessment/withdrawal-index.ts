import { createHmac, randomBytes } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { encryptField, decryptField } from '../../utils/encryption'
import { StudyCommandError } from './study-service'
type Tx = Prisma.TransactionClient

export function fingerprint(secret:Buffer, kind:string, value:string) {
  return createHmac('sha256',secret).update(JSON.stringify([kind,value])).digest('hex')
}
export function withdrawalSubject(secret:Buffer,studyId:string,identityId:string) {
  return fingerprint(secret,'study-subject',JSON.stringify([studyId,identityId]))
}
// Only the same participant and the same key can correlate two attempts at a command.
// Encode the HMAC as a UUID to use the existing command receipt uniqueness constraint.
export function withdrawalCommandIdentity(secret:Buffer,identityId:string,key:string) {
  const source=JSON.stringify([identityId,key])
  const bytes=Buffer.from(fingerprint(secret,'command-key',source),'hex').subarray(0,16)
  bytes[6]=(bytes[6]&0x0f)|0x40
  bytes[8]=(bytes[8]&0x3f)|0x80
  const hex=bytes.toString('hex')
  return {actorId:'teacher-withdrawal:'+fingerprint(secret,'command-actor',source),
    idempotencyKey:[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-')}
}
function unwrap(cipher:string,projectId:string) {
  const box=z.object({projectId:z.string().min(1),key:z.string().regex(/^[0-9a-f]{64}$/)}).strict().parse(decryptField(cipher))
  if (box.projectId !== projectId) throw new Error('Withdrawal key does not belong to this project')
  return Buffer.from(box.key,'hex')
}
export async function withdrawalKey(tx:Tx,projectId:string) {
  const stored=await tx.teacherWithdrawalKey.findUnique({where:{projectId}})
  if (stored) return unwrap(stored.keyCipher,projectId)
  const cipher=encryptField({projectId,key:randomBytes(32).toString('hex')})
  await tx.$executeRaw`INSERT INTO teacher_withdrawal_keys (project_id,key_cipher)
    VALUES (${projectId},${cipher}) ON CONFLICT (project_id) DO NOTHING`
  const row=await tx.teacherWithdrawalKey.findUniqueOrThrow({where:{projectId}})
  return unwrap(row.keyCipher,projectId)
}

// Both commands hold the Survey participant row lock before inspecting withdrawal state.
export async function assertTeacherEnrollmentNotErased(tx:Tx,projectId:string,studyId:string,identityId:string,key:string) {
  const row=await tx.teacherWithdrawalKey.findUnique({where:{projectId}})
  if (!row) return
  const secret=unwrap(row.keyCipher,projectId)
  const subjectDigest=withdrawalSubject(secret,studyId,identityId)
  const erased=await tx.teacherWithdrawalReceipt.findUnique({where:{studyId_subjectDigest_scope:{studyId,subjectDigest,scope:'DELETE_IDENTIFIABLE'}},select:{id:true}})
  if (erased) throw new StudyCommandError(403,'WITHDRAWN','已撤回参加')
  const prior=await tx.teacherStudyCommand.findUnique({where:{actorId_idempotencyKey:withdrawalCommandIdentity(secret,identityId,key)},select:{id:true}})
  if (prior) throw new StudyCommandError(409,'IDEMPOTENCY_CONFLICT','请求键已用于撤回操作')
}
