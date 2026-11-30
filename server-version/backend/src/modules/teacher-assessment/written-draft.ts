import { createHash } from 'node:crypto'
import { z } from 'zod'
import { decryptUnifiedRuntimePayload } from '../assessment-runtime/security'
import { acknowledged } from './bank.compiler'
import type { compileEvidenceModule } from './evidence-module'
import { inconsistentFinal, reconcileTeacherFinal, type NativeFinal } from './module-native-evidence'
import { teacherNativeDigest, type TeacherNativeChild } from './native-host'
import { confirmedEvidence } from './ordered-evidence'
import { StudyCommandError } from './study-service'

const moduleKey=z.enum(['B-CREATE','B-EXP','C-REVISION'])
const key=z.string().min(1).max(160),time=z.iso.datetime()
const fields=z.record(key,z.string().max(2000))
const issue=z.object({firstAt:time,lastAt:time,count:z.number().int().positive()}).strict()
const pending=z.object({nodeKey:key,presentedAt:time.nullable(),fields,needsRedisplay:z.boolean(),displayFailure:issue.optional(),feedbackHash:z.string().regex(/^[a-f0-9]{64}$/).optional()}).strict()
const step=z.object({nodeKey:key,presentedAt:time,confirmedAt:time,displayFailure:issue.optional(),feedbackHash:z.string().regex(/^[a-f0-9]{64}$/).optional(),fields:z.array(z.object({
  fieldId:key,value:z.string().max(2000).nullable(),
}).strict()).min(1).max(4)}).strict()
const schema=z.object({version:z.literal(6),moduleId:moduleKey,childId:z.uuid(),definitionHash:z.string().regex(/^[a-f0-9]{64}$/),
  epoch:z.number().int().positive(),acknowledgedAt:time,entryResponse:z.literal('ACKNOWLEDGED'),steps:z.array(step).max(6),pending:pending.nullable()}).strict()
export type WrittenDraft=z.infer<typeof schema>
export type NativeWrittenWork=ReturnType<typeof compileEvidenceModule> & {moduleId:z.infer<typeof moduleKey>;itemIds:string[];entryGuidance:string}
const base=z.object({revision:z.number().int().positive(),nodeKey:key})
export const writtenInput=z.discriminatedUnion('action',[
  base.extend({action:z.literal('PRESENTED'),deliveryRef:z.string().regex(/^[a-f0-9]{64}$/).optional(),
    feedbackHash:z.string().regex(/^[a-f0-9]{64}$/).optional()}).strict(),base.extend({action:z.literal('REPORT_DISPLAY_FAILURE')}).strict(),
  base.extend({action:z.literal('WRITE_FIELD'),fieldId:key,text:z.string().max(2000)}).strict(),
  base.extend({action:z.literal('CONFIRM_WORK'),skippedFieldIds:z.array(key).max(4).default([])}).strict(),
  base.extend({action:z.literal('SKIP')}).strict(),base.extend({action:z.literal('READ_FEEDBACK')}).strict(),
])
const conflict=(code:string,message:string):never=>{throw new StudyCommandError(409,code,message)}
export function readWrittenDraft(child:TeacherNativeChild & {teacherDraftCipher:string|null}) {
  if (!child.teacherDraftCipher) return inconsistentFinal()
  const draft=schema.parse(decryptUnifiedRuntimePayload(child.teacherDraftCipher))
  if (draft.childId!==child.id || draft.moduleId!==child.teacherModuleId || draft.definitionHash!==child.definitionHash || draft.epoch!==child.attemptEpoch)
    return inconsistentFinal()
  return draft
}

export function writtenProgress(source:NativeWrittenWork,draft:WrittenDraft) {
  const evidence=confirmedEvidence(source,draft,draft.steps)
  const nextId=source.itemIds[draft.steps.length]
  const stage=source.definition.flow.confirmationOrder?source.currentStage(evidence.capture.events,evidence.capture.unansweredReasons):
    nextId?source.itemStage(nextId+'-RESPONSE'):null
  if (draft.pending && draft.pending.nodeKey!==stage?.nodeKey) return inconsistentFinal()
  return {evidence,stage}
}

export function writtenItem(source:NativeWrittenWork,draft:WrittenDraft) {
  const {stage}=writtenProgress(source,draft)
  const isFeedback=stage?.stageId==='FEEDBACK'
  const reviewing=stage && ['REVISION','REVISED','RATIONALE'].includes(stage.stageId)
  const initial=reviewing?draft.steps.find(step=>step.nodeKey===stage.itemId+'-INITIAL'):null
  const revised=stage?.stageId==='RATIONALE'?draft.steps.find(step=>step.nodeKey===stage.itemId+'-REVISED'):null
  const material=stage?.stimulus
  const stimulus=typeof material==='string'?material:material && 'audience' in material?
    [material.audience,material.material,material.optionalDrawing].join('\n\n'):''
  const describe=(step:typeof initial|undefined)=>step?.fields.map(field=>field.fieldId+'：'+(field.value??'已跳过')).join('\n')
  const priorFeedback=initial?draft.steps.find(step=>step.nodeKey===stage!.itemId+'-FEEDBACK'):null
  // The authored feedback itself is protected by the confirmed path. Recovery of the revision page must also work on a new device.
  const beforeFeedback=priorFeedback?confirmedEvidence(source,draft,draft.steps.slice(0,draft.steps.indexOf(priorFeedback))).capture:null
  const feedbackText=beforeFeedback?source.currentStage(beforeFeedback.events,beforeFeedback.unansweredReasons)?.stem:undefined
  return {itemId:stage?.nodeKey??source.moduleId+'-END',moduleId:source.moduleId,type:!stage?'MODULE_END':isFeedback?'FEEDBACK':
    source.moduleId==='B-EXP'?'EXPLANATION_OPEN':source.moduleId==='C-REVISION'?'MULTISTAGE_CONSTRUCTED_RESPONSE':'CREATE_REVISE_OPEN',currentStage:stage?.stageId??'END',
    stem:isFeedback?stage.responseFields[0].prompt:stage?.stem??'本模块已完成',
    stimulusText:[stage?.itemStem,stimulus,initial?'已确认的初稿\n'+describe(initial):'',revised?'已确认的修订稿\n'+describe(revised):''].filter(Boolean).join('\n\n'),
    unlockedTeachingText:isFeedback?stage.stem:feedbackText??'',frames:[],options:[],confidenceOptions:[],
    responseFields:stage?.responseFields.flatMap(f=>f.type==='TEXT'?[{fieldId:f.fieldId,prompt:f.prompt,maxUtf16Length:f.maxLength}]:[])??[],
    targetSeconds:stage && (stage.stageId==='INITIAL'||stage.stageId==='RESPONSE')?stage.itemTargetSeconds:0,allowSkip:true as const}
}

// Only the authenticated GET response carries this receipt. No public answer or short task identifier can recreate it.
export function feedbackDeliveryProof(draft:WrittenDraft,revision:number,nodeKey:string,text:string) {
  const feedbackHash=createHash('sha256').update(text).digest('hex')
  const deliveryRef=teacherNativeDigest(JSON.stringify(['teacher-feedback-delivery-v1',draft.childId,draft.moduleId,draft.epoch,
    draft.definitionHash,nodeKey,revision,feedbackHash]))
  return {feedbackHash,deliveryRef}
}

export function advanceWrittenDraft(source:NativeWrittenWork,draft:WrittenDraft,input:z.infer<typeof writtenInput>,at:string) {
  const {stage}=writtenProgress(source,draft)
  if (!stage || input.nodeKey!==stage.nodeKey) return conflict('STAGE_LOCKED','只可操作当前作品阶段')
  const feedback=stage.stageId==='FEEDBACK'
  if (input.action==='PRESENTED' || input.action==='REPORT_DISPLAY_FAILURE') {
    if (input.action==='REPORT_DISPLAY_FAILURE' && !feedback) return conflict('STAGE_LOCKED','当前不是反馈页')
    const p=draft.pending??={nodeKey:stage.nodeKey,presentedAt:null,fields:{},needsRedisplay:false}
    if (input.action==='PRESENTED') {
      if (feedback) {
        const expected=feedbackDeliveryProof(draft,input.revision,stage.nodeKey,stage.stem)
        if (input.feedbackHash!==expected.feedbackHash || input.deliveryRef!==expected.deliveryRef)
          return conflict('FEEDBACK_DELIVERY_REQUIRED','请重新获取当前反馈，展示后再确认')
        p.feedbackHash=expected.feedbackHash
      } else if (input.feedbackHash || input.deliveryRef) return conflict('STAGE_LOCKED','当前不是反馈页')
      p.presentedAt??=at
      p.needsRedisplay=false
    }
    else {
      p.displayFailure={firstAt:p.displayFailure?.firstAt??at,lastAt:at,count:(p.displayFailure?.count??0)+1}
      p.presentedAt=null
      delete p.feedbackHash
      p.needsRedisplay=true
    }
    return
  }
  const p=draft.pending
  if (!p?.presentedAt || p.needsRedisplay) return conflict('EXPOSURE_REQUIRED','请先重新展示并确认当前页面')
  let confirmed:z.infer<typeof step>['fields']
  if (feedback) {
    if (input.action!=='READ_FEEDBACK') return conflict('STAGE_LOCKED','请在阅读反馈后进入修订')
    if (p.feedbackHash!==createHash('sha256').update(stage.stem).digest('hex')) return inconsistentFinal()
    confirmed=[{fieldId:stage.responseFields[0].fieldId,value:acknowledged}]
  } else {
    if (input.action==='WRITE_FIELD') {
      const field=stage.responseFields.find(v=>v.fieldId===input.fieldId)
      if (field?.type!=='TEXT' || input.text.length>field.maxLength) throw new StudyCommandError(422,'INVALID_FIELD','字段或文字长度不符合当前阶段')
      p.fields[field.fieldId]=input.text
      return
    }
    if (input.action!=='CONFIRM_WORK' && input.action!=='SKIP') return conflict('STAGE_LOCKED','请填写作品或明确跳过')
    confirmed=stage.responseFields.map(({fieldId})=>({fieldId,value:input.action==='SKIP'||!p.fields[fieldId]?.trim()?null:p.fields[fieldId]}))
    if (input.action==='CONFIRM_WORK') {
      const missing=confirmed.filter(f=>f.value===null)
      if (input.skippedFieldIds.length!==missing.length || !missing.every(f=>input.skippedFieldIds.includes(f.fieldId)))
        return conflict('BLANK_FIELDS_UNCONFIRMED','请确认需要跳过的空白字段')
    }
  }
  draft.steps.push({nodeKey:stage.nodeKey,presentedAt:p.presentedAt,confirmedAt:at,fields:confirmed,...(p.feedbackHash?{feedbackHash:p.feedbackHash}:{}),...(p.displayFailure?{displayFailure:p.displayFailure}:{})})
  draft.pending=null
}

export function writtenFinal(source:NativeWrittenWork,draft:WrittenDraft,input:NativeFinal) {
  if (input.definitionHash!==draft.definitionHash || input.attemptEpoch!==draft.epoch) return inconsistentFinal()
  const {stage,evidence}=writtenProgress(source,draft)
  if (stage) return conflict('MODULES_PENDING','仍有作品页面待确认')
  return reconcileTeacherFinal(input,evidence)
}
