import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { decryptUnifiedRuntimePayload } from '../assessment-runtime/security'
import type { compileNewTeacherLearning } from './learning-a'
import { inconsistentFinal, reconcileTeacherFinal, type NativeFinal } from './module-native-evidence'
import type { TeacherNativeChild } from './native-host'
import { orderedEvidence } from './ordered-evidence'
import { StudyCommandError } from './study-service'

export type NativeLearning = ReturnType<typeof compileNewTeacherLearning>
const key=z.string().min(1).max(160), time=z.iso.datetime()
const field=z.object({presentedAt:time,value:z.string().max(2000).nullable(),skipped:z.boolean()}).strict()
const displayFailure=z.object({eventRef:z.uuid(),source:z.literal('PARTICIPANT_DISPLAY'),firstAt:time,lastAt:time,count:z.number().int().positive()}).strict()
const pending=z.object({nodeKey:key,cursor:z.number().int().min(0).max(3),fields:z.record(key,field),
  reviewPresentedAt:time.nullable(),displayFailure:displayFailure.optional(),needsRedisplay:z.boolean()}).strict()
const step=z.object({nodeKey:key,presentedAt:time,confirmedAt:time,reviewPresentedAt:time.nullable(),displayFailure:displayFailure.optional(),
  exposureKind:z.enum(['CONTENT','ERROR_SCREEN']).optional(),
  fields:z.array(z.object({fieldId:key,presentedAt:time,value:z.string().max(2000).nullable(),missingReason:z.literal('TECHNICAL_FAILURE').optional()}).strict()).min(1).max(3)}).strict()
const schema=z.object({version:z.literal(4),moduleId:z.literal('A-LEARNING'),childId:z.uuid(),definitionHash:z.string().regex(/^[a-f0-9]{64}$/),
  epoch:z.number().int().positive(),acknowledgedAt:time,entryResponse:z.literal('ACKNOWLEDGED'),steps:z.array(step).max(12),pending:pending.nullable()}).strict()
export type LearningDraft=z.infer<typeof schema>
const base=z.object({revision:z.number().int().positive(),nodeKey:key})
export const learningInput=z.discriminatedUnion('action',[
  base.extend({action:z.literal('PRESENTED')}).strict(),base.extend({action:z.literal('SELECT'),optionId:key}).strict(),
  base.extend({action:z.literal('WRITE_FIELD'),fieldId:key,text:z.string().max(2000)}).strict(),
  base.extend({action:z.literal('BACK')}).strict(),base.extend({action:z.literal('CONTINUE')}).strict(),base.extend({action:z.literal('SKIP')}).strict(),
  base.extend({action:z.literal('CONTINUE_AFTER_FAILURE'),eventRef:z.uuid()}).strict(),
  base.extend({action:z.literal('READ')}).strict(),base.extend({action:z.literal('CONFIRM_STAGE')}).strict(),base.extend({action:z.literal('REPORT_DISPLAY_FAILURE')}).strict(),
])
const conflict=(code:string,message:string):never=>{throw new StudyCommandError(409,code,message)}
export function readLearningDraft(child:TeacherNativeChild & {teacherDraftCipher:string|null}) {
  if (!child.teacherDraftCipher) return conflict('NATIVE_DRAFT_UNAVAILABLE','当前模块没有原生草稿')
  const draft=schema.parse(decryptUnifiedRuntimePayload(child.teacherDraftCipher))
  if (draft.childId!==child.id || draft.epoch!==child.attemptEpoch || draft.moduleId!==child.teacherModuleId || draft.definitionHash!==child.definitionHash)
    return conflict('NATIVE_BINDING_CONFLICT','草稿与原生作答不一致')
  return draft
}

export function learningProgress(source:NativeLearning,draft:LearningDraft) {
  const {stage,evidence}=orderedEvidence(source,draft,draft.steps)
  if (draft.pending && draft.pending.nodeKey!==stage?.nodeKey) return inconsistentFinal()
  const group=stage?.responseFields.length===3
  const reading=stage?.stageId==='MATERIAL' || stage?.stageId==='STANDARD_FEEDBACK'
  const cursor=draft.pending?.cursor??0,field=stage?.responseFields[cursor]
  const review=Boolean(group && stage && cursor===stage.responseFields.length)
  if (stage && !review && !field) return inconsistentFinal()
  const pageKey=!stage?'A-LEARNING-END':review?stage.nodeKey+'-SUMMARY':group?field!.fieldId:stage.nodeKey
  return {stage,evidence,group,reading,review,field,pageKey}
}

export function learningItem(source:NativeLearning,draft:LearningDraft) {
  const {stage,group,reading,review,field,pageKey}=learningProgress(source,draft)
  let stem=stage?.stem??'已完成两套学习任务，可提交本模块。'
  let stimulusText=typeof stage?.stimulus==='string' && !reading?stage.stimulus:''
  if (group && field) stem=field.prompt
  if (review && stage) {
    stem='请核对本阶段的回答，确认后进入下一阶段。'
    stimulusText=stage.responseFields.map(f=>{
      const saved=draft.pending!.fields[f.fieldId]
      const chosen=f.type==='CHOICE'?f.options.find(o=>o.optionId===saved?.value):undefined
      return f.prompt+'\n'+(chosen?.text??'已跳过')
    }).join('\n\n')
  }
  const type=!stage?'MODULE_END':review?'STAGE_REVIEW':group?'SINGLE_CHOICE':reading?stage.stageId:'OPEN_TEXT'
  return {itemId:pageKey,moduleId:'A-LEARNING',type,currentStage:stage?.nodeKey??'END',stem,stimulusText,
    unlockedTeachingText:reading && typeof stage?.stimulus==='string'?stage.stimulus:'',frames:[],
    options:field?.type==='CHOICE'?field.options.map(({optionId,text})=>({optionId,text})):[],
    responseFields:field?.type==='TEXT'?[{fieldId:field.fieldId,prompt:field.prompt,maxUtf16Length:field.maxLength}]:[],
    targetSeconds:review?0:field?.targetSeconds??stage?.itemTargetSeconds??0,allowSkip:true as const,confidenceOptions:[]}
}

export function advanceLearningDraft(source:NativeLearning,draft:LearningDraft,input:z.infer<typeof learningInput>,at:string) {
  const {stage,group,reading,review,field,pageKey}=learningProgress(source,draft)
  if (!stage || input.nodeKey!==pageKey) return conflict('STAGE_LOCKED','仅可操作当前学习页')
  const state=draft.pending??={nodeKey:stage.nodeKey,cursor:0,fields:{},reviewPresentedAt:null,needsRedisplay:false}
  if (input.action==='REPORT_DISPLAY_FAILURE') {
    if (!reading) return conflict('STAGE_LOCKED','当前页面没有学习材料或反馈')
    const prior=state.displayFailure
    state.displayFailure=prior?{...prior,eventRef:state.needsRedisplay?prior.eventRef:randomUUID(),lastAt:at,count:prior.count+1}:{eventRef:randomUUID(),source:'PARTICIPANT_DISPLAY',firstAt:at,lastAt:at,count:1}
    state.needsRedisplay=true
    return
  }
  if (input.action==='CONTINUE_AFTER_FAILURE') {
    const failure=state.displayFailure
    if (!reading || field?.fieldId!=='disposition' || !state.needsRedisplay || !failure || failure.eventRef!==input.eventRef)
      return conflict('TECHNICAL_EVIDENCE_REQUIRED','请核对当前材料或反馈页的显示故障记录')
    // The error screen establishes a reached opportunity. No successful material presentation or reading is inferred.
    const content=state.fields[field.fieldId],presentedAt=content?.presentedAt??failure.firstAt
    draft.steps.push({nodeKey:stage.nodeKey,presentedAt,confirmedAt:at,reviewPresentedAt:null,displayFailure:failure,
      exposureKind:content?'CONTENT':'ERROR_SCREEN',fields:[{fieldId:field.fieldId,presentedAt,value:null,missingReason:'TECHNICAL_FAILURE'}]})
    draft.pending=null
    return
  }
  if (input.action==='PRESENTED') {
    if (review) state.reviewPresentedAt??=at
    else state.fields[field!.fieldId]??={presentedAt:at,value:null,skipped:false}
    state.needsRedisplay=false
    return
  }
  if (input.action==='BACK') {
    if (!group || !state.cursor) return conflict('STAGE_LOCKED','已提交的学习阶段不可返回')
    state.cursor--
    state.reviewPresentedAt=null
    return
  }
  const saved=field?state.fields[field.fieldId]:undefined
  if (state.needsRedisplay || (review?!state.reviewPresentedAt:!saved)) return conflict('EXPOSURE_REQUIRED','请先展示当前学习页')
  if (input.action==='SELECT') {
    if (!group || field?.type!=='CHOICE' || !field.options.some(o=>o.optionId===input.optionId)) throw new StudyCommandError(422,'INVALID_OPTION','请选择当前学习题的选项')
    saved!.value=input.optionId
    saved!.skipped=false
    return
  }
  if (input.action==='WRITE_FIELD') {
    if (field?.type!=='TEXT' || input.fieldId!==field.fieldId) return conflict('STAGE_LOCKED','只可填写当前修订')
    if (input.text.length>field.maxLength) throw new StudyCommandError(422,'TEXT_TOO_LONG','修订超出本题字数上限')
    saved!.value=input.text
    saved!.skipped=false
    return
  }
  if (group && !review) {
    if (input.action==='SKIP') {saved!.value=null;saved!.skipped=true}
    else if (input.action!=='CONTINUE') return conflict('STAGE_LOCKED','请先完成并核对本阶段各题')
    if (!saved!.value && !saved!.skipped) return conflict('ANSWER_OR_SKIP_REQUIRED','请选择答案或明确跳过本题')
    state.cursor++
    return
  }
  if (reading) {
    if (input.action!=='READ' && input.action!=='SKIP') return conflict('READING_DISPOSITION_REQUIRED','请确认已阅读或明确跳过此页')
    saved!.value=input.action==='READ'?'READ':'SKIPPED'
  } else if (!review && input.action==='SKIP') {
    saved!.value=null
    saved!.skipped=true
  } else if (input.action!=='CONFIRM_STAGE') return conflict('STAGE_CONFIRMATION_REQUIRED','请明确提交当前阶段')
  const fields=stage.responseFields.map(f=>{
    const record=state.fields[f.fieldId]
    if (!record || (!record.value?.trim() && !record.skipped)) return conflict('ANSWER_OR_SKIP_REQUIRED','请完成回答或明确记为跳过')
    return {fieldId:f.fieldId,presentedAt:record.presentedAt,value:record.skipped?null:record.value}
  })
  draft.steps.push({nodeKey:stage.nodeKey,presentedAt:fields[0].presentedAt,confirmedAt:at,fields,reviewPresentedAt:state.reviewPresentedAt,
    ...(state.displayFailure?{displayFailure:state.displayFailure}:{})})
  draft.pending=null
}

export function learningFinal(source:NativeLearning,draft:LearningDraft,input:NativeFinal) {
  if (input.attemptEpoch!==draft.epoch || input.definitionHash!==draft.definitionHash) return inconsistentFinal()
  const {stage,evidence}=learningProgress(source,draft)
  if (stage) return conflict('MODULES_PENDING','请先确认当前学习阶段')
  return reconcileTeacherFinal(input,evidence)
}
