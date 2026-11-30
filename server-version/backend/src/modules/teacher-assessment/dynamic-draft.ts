import { z } from 'zod'
import { decryptUnifiedRuntimePayload } from '../assessment-runtime/security'
import type { compileDynamicModule } from './dynamic-native'
import { beginTeacherCapture, inconsistentFinal, reconcileTeacherFinal, type NativeFinal } from './module-native-evidence'
import type { TeacherNativeChild } from './native-host'
import { StudyCommandError } from './study-service'

export type NativeDynamic = ReturnType<typeof compileDynamicModule>
const key = z.string().min(1).max(256)
const confirmed = z.object({ nodeKey: key, fieldId: z.enum(['action','continue']), value: key,
  presentedAt: z.iso.datetime(), confirmedAt: z.iso.datetime() }).strict()
const pending = z.object({ nodeKey: key, presentedAt: z.iso.datetime(), optionId: key.nullable() }).strict()
const schema = z.object({ version: z.literal(3), childId: z.uuid(), moduleId: z.literal('B-DYN'), definitionHash: z.string().regex(/^[a-f0-9]{64}$/),
  epoch: z.number().int().positive(), acknowledgedAt: z.iso.datetime(), entryResponse: z.literal('ACKNOWLEDGED'),
  steps: z.array(confirmed).max(12), pending: pending.nullable() }).strict()
export type DynamicDraft = z.infer<typeof schema>
const base = z.object({ revision: z.number().int().positive(), nodeKey: key })
export const dynamicInput = z.discriminatedUnion('action', [
  base.extend({action:z.literal('PRESENTED')}).strict(), base.extend({action:z.literal('SELECT'),optionId:key}).strict(),
  base.extend({action:z.literal('CONTINUE')}).strict(), base.extend({action:z.literal('SKIP')}).strict(), base.extend({action:z.literal('STOP_CASE')}).strict(),
])
const conflict = (code:string, message:string):never => { throw new StudyCommandError(409,code,message) }

export function readDynamicDraft(child: TeacherNativeChild & {teacherDraftCipher:string|null}) {
  if (!child.teacherDraftCipher) return conflict('NATIVE_DRAFT_UNAVAILABLE','当前模块没有原生草稿')
  const draft = schema.parse(decryptUnifiedRuntimePayload(child.teacherDraftCipher))
  if (draft.childId !== child.id || draft.epoch !== child.attemptEpoch || draft.moduleId !== child.teacherModuleId || draft.definitionHash !== child.definitionHash)
    return conflict('NATIVE_BINDING_CONFLICT','草稿与原生作答不一致')
  return draft
}

export function dynamicProgress(source: NativeDynamic, draft: DynamicDraft) {
  const identity = { definition: source.definition, definitionHash: source.runtime.sourceDefinitionHash }
  const choices = draft.steps.map(s => ({sceneKey:s.nodeKey,channelKey:s.fieldId,responseValue:s.value,responseRevision:1}))
  const evidence = beginTeacherCapture('B-DYN', draft, identity, {definitionHash:draft.definitionHash,attemptEpoch:draft.epoch}, choices)
  function confirmNode(nodeKey:string, at:string) {
    evidence.capture.events.push({type:'NODE_CONFIRMED',nodeKey,historyIdentity:evidence.history(nodeKey),relativeTimeMs:evidence.relative(at)})
  }
  confirmNode('B-DYN-ENTRY',draft.acknowledgedAt)
  for (const step of draft.steps) {
    evidence.expose(step.nodeKey,step.presentedAt)
    evidence.commit(step.nodeKey,step.fieldId,step.value,step.confirmedAt)
    confirmNode(step.nodeKey,step.confirmedAt)
  }
  const stage = source.currentStage(evidence.capture.events)
  if (draft.pending && draft.pending.nodeKey !== stage?.nodeKey) return inconsistentFinal()
  return {evidence,stage}
}

export function dynamicItem(source: NativeDynamic, draft: DynamicDraft) {
  const {stage} = dynamicProgress(source,draft)
  const field = stage?.responseFields[0]
  const consequence = field?.fieldId === 'continue'
  const options = field?.type === 'CHOICE' && !consequence ? field.options.map(({optionId,text}) => ({optionId,text})) : []
  return {itemId:stage?.itemId ?? 'B-DYN-END',moduleId:'B-DYN',type:stage ? consequence ? 'DYNAMIC_CONSEQUENCE' : 'DYNAMIC_THREE_ROUND' : 'MODULE_END',
    currentStage:stage?.nodeKey ?? 'END',stem:stage ? consequence ? field!.prompt : stage.stem : '已完成本模块，可提交已确认的记录。',
    stimulusText:[stage?.itemStem,typeof stage?.stimulus === 'string' ? stage.stimulus : ''].filter(Boolean).join('\n\n'),
    unlockedTeachingText:consequence ? stage!.stem : '',frames:[],options,responseFields:[],targetSeconds:stage?.itemTargetSeconds ?? 0,
    confidenceOptions:[],allowSkip:true as const}
}

export function advanceDynamicDraft(source: NativeDynamic, draft: DynamicDraft, input: z.infer<typeof dynamicInput>, at:string) {
  const {stage} = dynamicProgress(source,draft)
  if (!stage || input.nodeKey !== stage.nodeKey) return conflict('STAGE_LOCKED','仅可操作本情境的当前页面')
  const field = stage.responseFields[0]
  if (field.type !== 'CHOICE' || (field.fieldId !== 'action' && field.fieldId !== 'continue')) return inconsistentFinal()
  if (input.action === 'PRESENTED') {
    draft.pending ??= {nodeKey:stage.nodeKey,presentedAt:at,optionId:null}
    return
  }
  const saved = draft.pending
  if (!saved) return conflict('EXPOSURE_REQUIRED','请先展示本轮材料')
  if (input.action === 'SELECT') {
    if (field.fieldId !== 'action' || !field.options.some(o => o.optionId === input.optionId))
      throw new StudyCommandError(422,'INVALID_OPTION','请选择当前轮次提供的行动')
    saved.optionId = input.optionId
    return
  }
  if (field.fieldId === 'continue' && input.action !== 'CONTINUE') return conflict('STAGE_LOCKED','请确认已阅读本轮后果')
  const value = field.fieldId === 'continue' ? 'CONTINUE' : input.action === 'STOP_CASE' ? 'STOPPED' : input.action === 'SKIP' ? 'SKIPPED' : saved.optionId
  if (!value) return conflict('ANSWER_OR_SKIP_REQUIRED','请选择行动、跳过本轮或结束本情境')
  draft.steps.push({nodeKey:stage.nodeKey,fieldId:field.fieldId,value,presentedAt:saved.presentedAt,confirmedAt:at})
  draft.pending = null
}

export function dynamicFinal(source: NativeDynamic, draft: DynamicDraft, input: NativeFinal) {
  if (input.definitionHash !== draft.definitionHash || input.attemptEpoch !== draft.epoch) return inconsistentFinal()
  const {stage,evidence} = dynamicProgress(source,draft)
  if (stage) return conflict('MODULES_PENDING','请完成已开放的情境或明确结束该情境')
  return reconcileTeacherFinal(input,evidence)
}
