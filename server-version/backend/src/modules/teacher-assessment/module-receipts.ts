import type { Prisma } from '@prisma/client'
import type { AttemptManifest } from './attempt-plan'
import { StudyCommandError } from './study-service'

export function currentOnlineModule(manifest:AttemptManifest,order:readonly string[],receipts:ReadonlyMap<string,unknown>) {
  const online=new Set(manifest.moduleBindings.filter(b=>b.kind==='PARTICIPANT_RUNTIME').map(b=>b.moduleId))
  return order.find(id=>online.has(id) && !receipts.has(id))
}

type Receipt={moduleId:string;nativeAttemptId:string;nativeSubmissionId:string;nativePayloadHash:string;valid:boolean}
export async function acceptedModuleReceipts(tx:Prisma.TransactionClient,parent:{id:string;attemptEpoch:number}) {
  const rows=await tx.$queryRaw<Receipt[]>`SELECT r.module_id AS "moduleId",r.native_attempt_id AS "nativeAttemptId",
    r.native_submission_id::text AS "nativeSubmissionId",r.native_payload_hash AS "nativePayloadHash",
    COALESCE(c.teacher_attempt_id=r.teacher_attempt_id AND c.teacher_module_id=r.module_id AND c.attempt_epoch=${parent.attemptEpoch}
      AND c.status='COMPLETED' AND c.submission_id=r.native_submission_id::text AND c.submission_payload_hash=r.native_payload_hash
      AND c.definition_hash=r.definition_hash AND c.compiled_runtime_hash=r.compiled_runtime_hash AND c.scoring_version=r.scoring_version
      AND c.canonical_result_encrypted IS NOT NULL AND raw.attempt_epoch=c.attempt_epoch AND raw.payload_hash=r.native_payload_hash,false) AS valid
    FROM teacher_module_receipts r LEFT JOIN situational_attempts c ON c.id=r.native_attempt_id
    LEFT JOIN situational_raw_submissions raw ON raw.attempt_id=c.id WHERE r.teacher_attempt_id=${parent.id}::uuid`
  if (rows.some(r=>!r.valid)) throw new StudyCommandError(409,'NATIVE_RECEIPT_CONFLICT','原生回执与冻结作答不一致')
  return new Map(rows.map(r=>[r.moduleId,r]))
}
