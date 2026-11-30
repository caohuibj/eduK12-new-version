import { z } from 'zod'
import { decryptUnifiedRuntimePayload } from '../assessment-runtime/security'
import type { NativeSelfReport, NativeReflection, NativeResources } from './self-report'
import { beginTeacherCapture, inconsistentFinal, type NativeFinal } from './module-native-evidence'
import type { TeacherNativeChild } from './native-host'
import { StudyCommandError } from './study-service'

const key = z.string().min(1).max(128)
const time = z.iso.datetime()
const topics = z.array(key).max(2).refine(ids=>new Set(ids).size===ids.length)
const response = z.object({presentedAt:time,optionId:key.nullable(),confirmedAt:time.nullable()}).strict()
const identity=z.object({
  childId:z.uuid(),definitionHash:z.string().regex(/^[a-f0-9]{64}$/),
  epoch:z.number().int().positive(),acknowledgedAt:time,entryResponse:z.literal('ACKNOWLEDGED'),
  items:z.record(key,response),
})
const reflection=identity.extend({version:z.literal(5),moduleId:z.literal('A-REFLECTION'),index:z.number().int().min(0).max(8),selectedTopics:topics,
  topicsPresentedAt:time.nullable(),topicsConfirmedAt:time.nullable(),
}).strict()
const resources=identity.extend({version:z.literal(7),moduleId:z.literal('C-RESOURCES'),index:z.number().int().min(0).max(12)}).strict()
const schema=z.discriminatedUnion('version',[reflection,resources])
export type SelfReportDraft = z.infer<typeof schema>
const base = z.object({revision:z.number().int().positive(),nodeKey:key})
export const selfReportInput = z.discriminatedUnion('action',[
  base.extend({action:z.literal('PRESENTED')}).strict(),base.extend({action:z.literal('SELECT'),optionId:key}).strict(),
  base.extend({action:z.literal('CONTINUE')}).strict(),base.extend({action:z.literal('SKIP')}).strict(),
  base.extend({action:z.literal('SAVE_TOPICS'),selectedTopics:topics}).strict(),base.extend({action:z.literal('CONFIRM_TOPICS')}).strict(),
])
export function readSelfReportDraft(child:TeacherNativeChild & {teacherDraftCipher:string|null}) {
  if (!child.teacherDraftCipher) return inconsistentFinal()
  const draft=schema.parse(decryptUnifiedRuntimePayload(child.teacherDraftCipher))
  if (draft.childId!==child.id || draft.epoch!==child.attemptEpoch || draft.moduleId!==child.teacherModuleId || draft.definitionHash!==child.definitionHash)
    return inconsistentFinal()
  return draft
}
export function selfReportItem(source:NativeSelfReport,draft:SelfReportDraft) {
  if (source.moduleId!==draft.moduleId) return inconsistentFinal()
  const {moduleId}=source
  const item=source.items[draft.index]
  const stage=item?source.itemStage(item.itemId+'-RESPONSE'):null
  const field=stage?.responseFields[0]
  const done=draft.version===5?Boolean(draft.topicsConfirmedAt):!item
  const topicPage=draft.version===5 && !item && !done
  return {itemId:item?.itemId??moduleId+(done?'-END':'-TOPICS'),moduleId,type:item?(draft.version===5?'SELF_RATING':'SELF_REPORT_ORDINAL'):done?'MODULE_END':'TOPIC_SELECTION',
    currentStage:item?'RESPONSE':done?'END':'TOPICS',stem:stage?.stem??(done?'本模块已完成':'请选择希望进一步讨论的主题，可选零至两项'),
    stimulusText:typeof stage?.stimulus==='string'?stage.stimulus:'',unlockedTeachingText:'',frames:[],
    options:field?.type==='CHOICE'?field.options.map(({optionId,text})=>({optionId,text})):
      topicPage?source.items.map(i=>({optionId:i.itemId,text:i.construct})):[],
    responseFields:[],targetSeconds:stage?.itemTargetSeconds??0,allowSkip:true as const,confidenceOptions:[]}
}
const locked=():never=>{throw new StudyCommandError(409,'STAGE_LOCKED','请先确认当前自述页')}
export function advanceSelfReportDraft(source:NativeSelfReport,draft:SelfReportDraft,input:z.infer<typeof selfReportInput>,at:string) {
  const page=selfReportItem(source,draft)
  if (page.itemId!==input.nodeKey || page.currentStage==='END') return locked()
  if (page.currentStage==='TOPICS' && draft.version===5) {
    if (input.action==='PRESENTED') {draft.topicsPresentedAt??=at;return}
    if (!draft.topicsPresentedAt) return locked()
    if (input.action==='SAVE_TOPICS') {
      if (input.selectedTopics.some(id=>!source.items.some(item=>item.itemId===id))) return locked()
      draft.selectedTopics=[...input.selectedTopics]
    } else if (input.action==='CONFIRM_TOPICS') draft.topicsConfirmedAt=at
    else return locked()
    return
  }
  if (input.action==='PRESENTED') {
    draft.items[page.itemId]??={presentedAt:at,optionId:null,confirmedAt:null}
    return
  }
  const saved=draft.items[page.itemId]
  if (!saved || saved.confirmedAt) return locked()
  if (input.action==='SELECT') {
    if (!page.options.some(o=>o.optionId===input.optionId)) return locked()
    saved.optionId=input.optionId
    return
  }
  if (input.action==='SKIP') saved.optionId=null
  else if (input.action!=='CONTINUE' || !saved.optionId) return locked()
  saved.confirmedAt=at
  draft.index++
}
export function selfReportEvidence(source:NativeSelfReport,draft:SelfReportDraft,input:Pick<NativeFinal,'definitionHash'|'attemptEpoch'>) {
  if (draft.moduleId!==source.moduleId) return inconsistentFinal()
  if (draft.index!==source.items.length) throw new StudyCommandError(409,'MODULES_PENDING','仍有自述条目待确认')
  if (draft.version===5) {
    if (!draft.topicsConfirmedAt || !draft.topicsPresentedAt) throw new StudyCommandError(409,'MODULES_PENDING','请确认希望讨论的主题，可不选择')
    if (draft.selectedTopics.some(id=>!source.items.some(item=>item.itemId===id))) return inconsistentFinal()
  }
  const evidence=beginTeacherCapture(source.moduleId,draft,{definition:source.definition,definitionHash:source.runtime.sourceDefinitionHash},input)
  for (const item of source.items) {
    const saved=draft.items[item.itemId],node=item.itemId+'-RESPONSE'
    if (!saved?.confirmedAt) return inconsistentFinal()
    evidence.expose(node,saved.presentedAt)
    if (saved.optionId===null) evidence.capture.unansweredReasons!.push({nodeKey:node,channelKey:'answer',reason:'PARTICIPANT_SKIPPED'})
    else {
      if (!item.options.some(o=>o.optionId===saved.optionId)) return inconsistentFinal()
      evidence.commit(node,'answer',saved.optionId,saved.confirmedAt)
    }
  }
  return evidence
}

// With the child FINAL committed, the database seals this encrypted draft along with the raw responses.
export function reflectionFacts(source:NativeReflection,child:TeacherNativeChild & {teacherDraftCipher:string|null}) {
  if (child.status!=='COMPLETED') return inconsistentFinal()
  const draft=readSelfReportDraft(child)
  selfReportEvidence(source,draft,{definitionHash:child.definitionHash,attemptEpoch:child.attemptEpoch})
  if (draft.version!==5) return inconsistentFinal()
  const selected=draft.selectedTopics.map(id=>source.items.find(item=>item.itemId===id)!)
  return {total:null,values:Object.fromEntries(source.items.map(item=>[item.itemId,
    item.options.find(option=>option.optionId===draft.items[item.itemId].optionId)?.value??null])),
    selectedTopics:[...draft.selectedTopics],displayedTopics:selected.map(item=>item.construct),
    selectedActions:selected.map(item=>item.feedback.reflection)}
}

export function resourceFacts(source:NativeResources,child:TeacherNativeChild & {teacherDraftCipher:string|null}) {
  if (child.status!=='COMPLETED') return inconsistentFinal()
  const draft=readSelfReportDraft(child)
  selfReportEvidence(source,draft,{definitionHash:child.definitionHash,attemptEpoch:child.attemptEpoch})
  const items=source.items.map(item=>{
    const optionId=draft.items[item.itemId].optionId
    const value=item.options.find(o=>o.optionId===optionId)?.rawValue??null
    return {itemId:item.itemId,construct:item.construct,optionId,rawValue:value,status:value===null?'SKIPPED':'ANSWERED',
      missingReason:value===null?(optionId??'PARTICIPANT_SKIPPED'):null}
  })
  return {items,resourceTotal:null}
}
