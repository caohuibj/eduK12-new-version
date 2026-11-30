import { timingSafeEqual } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { HEX_32_BYTE_KEY } from '../../utils/encryption'
import { getParticipantKey } from '../assessment-runtime/participant-key'
import { acceptedModuleReceipts } from './module-receipts'
import { initialModuleStates, type participantManifest, type AttemptManifest } from './attempt-plan'
import { StudyCommandError } from './study-service'

export const nativeIdentitySelect={id:true,teacherAttemptId:true,teacherModuleId:true,status:true,attemptEpoch:true,participantKey:true,
  instrumentKey:true,instrumentVersion:true,definitionHash:true,compiledRuntimeHash:true,teacherDraftRevision:true} as const
export type TeacherNativeChild=Prisma.SituationalAttemptGetPayload<{select:typeof nativeIdentitySelect}>
type Binding=AttemptManifest['moduleBindings'][number]
export function teacherNativeDigest(value:string) {
  if (!HEX_32_BYTE_KEY.test(process.env.DATA_PSEUDONYM_KEY??''))
    throw new StudyCommandError(503,'NATIVE_RUNTIME_UNAVAILABLE','原生作答服务尚未配置完成')
  return getParticipantKey(value)
}
export const teacherNativeSubject=(pseudonym:string)=>teacherNativeDigest('teacher-study-subject-v1:'+pseudonym)
export function verifyNativeChild(child:TeacherNativeChild,parent:{id:string;attemptEpoch:number},pseudonym:string,binding:Binding) {
  if (binding.kind!=='PARTICIPANT_RUNTIME'||child.teacherAttemptId!==parent.id||child.teacherModuleId!==binding.moduleId||
      child.attemptEpoch!==parent.attemptEpoch||child.participantKey!==teacherNativeSubject(pseudonym)||
      child.instrumentKey!==binding.instrumentKey||child.instrumentVersion!==binding.instrumentVersion||
      child.definitionHash!==binding.definitionHash||child.compiledRuntimeHash!==binding.compiledRuntimeHash||!child.teacherDraftRevision)
    throw new StudyCommandError(409,'NATIVE_BINDING_CONFLICT','原生作答与本人的冻结模块不一致')
}

function signature(child:TeacherNativeChild,expires:number) {
  return teacherNativeDigest(JSON.stringify(['teacher-native-launch-v1',child.participantKey,child.teacherAttemptId,child.teacherModuleId,
    child.attemptEpoch,child.id,child.definitionHash,child.compiledRuntimeHash,expires]))
}
export function teacherNativeLaunch(child:TeacherNativeChild,expires=Math.floor(Date.now()/1000)+300) {
  return {moduleId:child.teacherModuleId!,kind:'PARTICIPANT_RUNTIME' as const,state:'IN_PROGRESS' as const,
    nativeAttemptId:child.id,launchContextToken:expires+'.'+signature(child,expires),expiresAt:new Date(expires*1000).toISOString()}
}
export function verifyLaunchContext(child:TeacherNativeChild,token:string|undefined) {
  const match=/^(\d{10})\.([0-9a-f]{64})$/.exec(token??'')
  if (!match || Number(match[1])<=Date.now()/1000 || !timingSafeEqual(Buffer.from(match[2],'hex'),Buffer.from(signature(child,Number(match[1])),'hex')))
    throw new StudyCommandError(403,'LAUNCH_CONTEXT_REQUIRED','请重新读取本人的模块启动凭据')
}
export async function teacherModuleStates(tx:Prisma.TransactionClient,parent:{id:string;attemptEpoch:number},pseudonym:string,manifest:ReturnType<typeof participantManifest>,allowLaunch:boolean) {
  const rows=await tx.situationalAttempt.findMany({where:{teacherAttemptId:parent.id,attemptEpoch:parent.attemptEpoch},select:nativeIdentitySelect})
  const children=new Map(rows.map(r=>[r.teacherModuleId,r]))
  const receipts=await acceptedModuleReceipts(tx,parent)
  return initialModuleStates(manifest).map((initial,i)=>{
    const child=children.get(initial.moduleId)
    if (!child) return initial
    verifyNativeChild(child,parent,pseudonym,manifest.moduleBindings[i])
    if (child.status==='COMPLETED') {
      if (receipts.get(initial.moduleId)?.nativeAttemptId!==child.id) throw new StudyCommandError(409,'NATIVE_RECEIPT_CONFLICT','缺少已核验的原生回执')
      return {...initial,state:'SUBMITTED' as const,nativeAttemptId:child.id}
    }
    if (allowLaunch && child.status==='IN_PROGRESS') return teacherNativeLaunch(child)
    return {...initial,state:'IN_PROGRESS' as const,nativeAttemptId:child.id}
  })
}

const confidence=z.union([z.literal(25),z.literal(50),z.literal(75),z.literal(95)])
export const nativeDraftSchema=z.object({version:z.literal(1),childId:z.uuid(),moduleId:z.string().min(1),definitionHash:z.string().regex(/^[0-9a-f]{64}$/),
  epoch:z.number().int().positive(),acknowledgedAt:z.iso.datetime(),entryResponse:z.literal('ACKNOWLEDGED'),index:z.number().int().nonnegative(),
  history:z.array(z.object({at:z.iso.datetime(),nodeKey:z.string().min(1),action:z.enum(['PRESENTED','SELECT','CONFIDENCE','CONTINUE','BACK','SKIP']),
    optionId:z.string().optional(),value:confidence.nullable().optional()}).strict()).max(4096 + 4 * 24),
  items:z.record(z.string(),z.object({presentedAt:z.iso.datetime(),answerConfirmedAt:z.iso.datetime().optional(),confidencePresentedAt:z.iso.datetime().optional(),optionId:z.string().nullable(),confidence:confidence.nullable(),skipped:z.boolean(),
    updatedAt:z.iso.datetime()}).strict())}).strict().refine(draft => draft.history.length <= 4096 || ['B-EVID','B-GPK','B-SJT'].includes(draft.moduleId), 'Fixed draft history exceeds its limit')
export type TeacherNativeDraft=z.infer<typeof nativeDraftSchema>
