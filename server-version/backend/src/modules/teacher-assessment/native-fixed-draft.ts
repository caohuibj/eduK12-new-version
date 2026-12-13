import { z } from 'zod'
import { decryptUnifiedRuntimePayload } from '../assessment-runtime/security'
import { projectChoiceItem } from './bank.compiler'
import { nativeDraftSchema, type TeacherNativeDraft, type TeacherNativeChild } from './native-host'
import type { FixedChoiceModule } from './release.manifest'
import { StudyCommandError } from './study-service'

const conflict=(code:string,message:string):never=>{throw new StudyCommandError(409,code,message)}
export function readFixedDraft(child:TeacherNativeChild & {teacherDraftCipher:string|null}) {
  if (!child.teacherDraftCipher) return conflict('NATIVE_DRAFT_UNAVAILABLE','原生草稿不可用')
  const draft=nativeDraftSchema.parse(decryptUnifiedRuntimePayload(child.teacherDraftCipher))
  if (draft.childId!==child.id || draft.epoch!==child.attemptEpoch || draft.moduleId!==child.teacherModuleId || draft.definitionHash!==child.definitionHash)
    return conflict('NATIVE_BINDING_CONFLICT','草稿与原生作答不匹配')
  return draft
}

function confidenceAllowed(module:FixedChoiceModule,item:FixedChoiceModule['items'][number],answer:string|null) {
  return Boolean(item.binary && item.confidencePrompt && answer && (answer!=='DONT_KNOW' || module.scenario==='B'))
}
export function fixedFormalItem(module:FixedChoiceModule|undefined,draft:TeacherNativeDraft) {
  if (!module || draft.index>module.items.length) return conflict('NATIVE_DRAFT_UNAVAILABLE','当前正式模块不可用')
  const item=module.items[draft.index]
  const safe=item?projectChoiceItem(item):null
  const record=item?draft.items[item.itemId]:undefined
  const showConfidence=Boolean(item && confidenceAllowed(module,item,record?.optionId??null) && (module.scenario==='B' || record?.answerConfirmedAt))
  const probe=module.scenario!=='B' && showConfidence
  let endText='已到本模块末尾，可查看完成情况。'
  if (!item && module.scenario==='C') {
    const valid=module.items.filter(i=>{const answer=draft.items[i.itemId]?.optionId;return answer && answer!=='UNABLE_TO_JUDGE'}).length
    endText=`你已完成${valid}/${module.items.length}个作答单元。未回答部分会保留为空，不按错误计算。`
  }
  if (!item && module.scenario==='A' && module.items.every(i=>!i.binary)) {
    const choices=module.items.filter(i=>{const answer=draft.items[i.itemId]?.optionId; return answer && answer!=='UNABLE_TO_JUDGE'}).length
    endText=`本模块有${choices}题形成选择记录，${module.items.length-choices}题未形成选择记录。`
  }
  return {itemId:item?.itemId??(module.moduleId+'-END'),moduleId:module.moduleId,type:item?.type??'MODULE_END',
    currentStage:probe?'CONFIDENCE':item?'RESPONSE':'END',stem:probe?item.confidencePrompt!:safe?.stem??endText,
    stimulusText:probe?safe!.options.find(option=>option.optionId===record?.optionId)!.text:safe?.stimulus??'',
    unlockedTeachingText:'',frames:[],options:probe?[]:safe?.options??[],responseFields:[],targetSeconds:safe?.targetSeconds??0,allowSkip:true as const,
    confidenceOptions:showConfidence?[25,50,75,95]:[]}
}
const base=z.object({revision:z.number().int().positive(),nodeKey:z.string().min(1).max(256)})
export const fixedDraftInput=z.discriminatedUnion('action',[
  base.extend({action:z.literal('PRESENTED')}).strict(),
  base.extend({action:z.literal('SELECT'),optionId:z.string().min(1).max(80)}).strict(),
  base.extend({action:z.literal('CONFIDENCE'),value:z.union([z.literal(25),z.literal(50),z.literal(75),z.literal(95),z.null()])}).strict(),
  base.extend({action:z.literal('CONTINUE')}).strict(),base.extend({action:z.literal('BACK')}).strict(),
  base.extend({action:z.literal('SKIP')}).strict(),
])
// Keep a complete forward visit available even when repeated edits exhaust the draft journal.
export function assertRevisableDraftCapacity(module: FixedChoiceModule, draft: TeacherNativeDraft, action: z.infer<typeof fixedDraftInput>['action']) {
  const count = module.items.length
  if (action === 'BACK') {
    // Entry, one exposure per question, and at most three events per visit (answer, old confidence invalidation, new confidence).
    const visits = count + draft.history.filter(event => event.action === 'BACK').length + 1
    if (2 + count + 3 * visits > 4096) return conflict('NATIVE_EVENT_LIMIT', '已达到返回次数上限，可继续完成本模块')
  }
  if (draft.history.length < 4096 - 4 * count || action === 'CONTINUE' || action === 'SKIP') return
  if (action !== 'BACK') {
    for (let i = draft.history.length - 1; i >= 0; i--) {
      const previous = draft.history[i].action
      if (previous === 'BACK' || previous === 'CONTINUE' || previous === 'SKIP') break
      if (previous === action) return conflict('NATIVE_EVENT_LIMIT', '已达到重复编辑上限，可继续完成本题或跳过')
    }
    return
  }
  return conflict('NATIVE_EVENT_LIMIT', '已达到返回次数上限，可继续完成本模块')
}
export function advanceFixedDraft(module:FixedChoiceModule,draft:TeacherNativeDraft,input:z.infer<typeof fixedDraftInput>,at:string) {
  const current=fixedFormalItem(module,draft)
  if (input.nodeKey!==current.itemId) return conflict('STAGE_LOCKED','只可操作当前题目')
  if (input.action==='BACK') {
    if (module.scenario!=='B') return conflict('STAGE_LOCKED','本模块已确认的题目不可返回修改')
    if (!draft.index) return conflict('STAGE_LOCKED','当前已经是第一道题')
    draft.index--
    return
  }
  const item=module.items[draft.index]
  if (!item) return conflict('STAGE_LOCKED','本模块已到末尾')
  const record=draft.items[item.itemId]
  if (input.action==='PRESENTED') {
    if (current.currentStage==='CONFIDENCE' && record) record.confidencePresentedAt??=at
    if (!record) draft.items[item.itemId]={presentedAt:at,updatedAt:at,optionId:null,confidence:null,skipped:false}
    return
  }
  if (!record) return conflict('EXPOSURE_REQUIRED','请先确认当前题目已展示')
  if (input.action==='SELECT') {
    if (current.currentStage==='CONFIDENCE') return conflict('STAGE_LOCKED','已确认的答案不可修改')
    if (!item.binary && input.optionId==='DONT_KNOW') throw new StudyCommandError(422,'STATUS_NOT_ALLOWED_FOR_ITEM_TYPE','该题型不接受此状态')
    if (!current.options.some(o=>o.optionId===input.optionId)) throw new StudyCommandError(422,'INVALID_OPTION','请选择本题提供的选项')
    if (record.optionId!==input.optionId) {record.confidence=null;delete record.answerConfirmedAt}
    record.optionId=input.optionId
    record.skipped=false
  } else if (input.action==='CONFIDENCE') {
    if (!current.confidenceOptions.length) return conflict('CONFIDENCE_UNAVAILABLE','当前作答不收集信心')
    if (current.currentStage==='CONFIDENCE' && !record.confidencePresentedAt) return conflict('EXPOSURE_REQUIRED','请先展示信心页')
    record.confidence=input.value
  } else {
    if (current.currentStage==='CONFIDENCE') {
      if (!record.confidencePresentedAt) return conflict('EXPOSURE_REQUIRED','请先展示信心页')
      if (input.action==='SKIP') record.confidence=null
    } else {
      if (input.action==='SKIP') {record.skipped=true;record.optionId=null;record.confidence=null}
      if (!record.skipped && !record.optionId) return conflict('ANSWER_OR_SKIP_REQUIRED','请选择答案或明确跳过')
      record.answerConfirmedAt=at
      if (module.scenario!=='B' && confidenceAllowed(module,item,record.optionId)) {record.updatedAt=at;return}
    }
    draft.index++
  }
  record.updatedAt=at
}
