import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import { decryptUnifiedRuntimePayload } from '../assessment-runtime/security'
import { developmentAssignment, developmentReceipt, type compileDevelopmentLesson } from './learning-c'
import { developmentRecordSchema } from './development-native'
import { inconsistentFinal, reconcileTeacherFinal, type NativeFinal } from './module-native-evidence'
import { teacherNativeDigest, type TeacherNativeChild } from './native-host'
import { StudyCommandError } from './study-service'

export type DevelopmentLesson = ReturnType<typeof compileDevelopmentLesson>
const time=z.iso.datetime(), key=z.string().min(1).max(160), hash=z.string().regex(/^[0-9a-f]{64}$/)
const tokens=z.array(z.number().int().min(0).max(2)).length(6).refine(v=>v.reduce((a,b)=>a+b,0)<=4)
const ms=z.number().int().nonnegative()
const stat=z.object({cardId:key,activeVisibleMs:ms,hiddenMs:ms,revisitCount:ms}).strict()
const pending=z.object({presentedAt:time.nullable(),observedT1End:time.nullable().optional(),text:z.string().max(2000),allocation:tokens,
  currentCard:key.nullable(),cardPresented:z.boolean(),since:time.nullable(),stats:z.array(stat).max(3),
  failure:z.object({eventRef:z.uuid(),at:time,observedT1End:time.nullable().optional()}).strict().nullable()}).strict()
const draftSchema=z.object({version:z.literal(8),moduleId:z.enum(['C-L01','C-L02']),childId:z.uuid(),definitionHash:hash,
  epoch:z.number().int().positive(),acknowledgedAt:time,entryResponse:z.literal('ACKNOWLEDGED'),assignment:developmentAssignment,
  records:z.array(developmentRecordSchema.extend({receipt:developmentReceipt})).max(20),pending:pending.nullable()}).strict()
export type DevelopmentDraft=z.infer<typeof draftSchema>
const base=z.object({revision:z.number().int().positive(),nodeKey:key})
export const developmentInput=z.discriminatedUnion('action',[
  base.extend({action:z.literal('PRESENTED'),deliveryRef:hash}).strict(),
  base.extend({action:z.literal('WRITE'),text:z.string().max(2000)}).strict(),
  base.extend({action:z.literal('SET_ALLOCATION'),allocation:tokens}).strict(),
  base.extend({action:z.literal('VIEW_CARD'),cardId:key}).strict(),
  base.extend({action:z.literal('TELEMETRY'),cardId:key,activeVisibleMs:ms,hiddenMs:ms}).strict(),
  base.extend({action:z.enum(['CONFIRM','REPORT_DISPLAY_FAILURE'])}).strict(),
  base.extend({action:z.literal('CONFIRM_PLAN'),confirmUnused:z.boolean().optional()}).strict(),
  base.extend({action:z.literal('SKIP'),reason:z.string().trim().min(1).max(160).optional()}).strict(),
  base.extend({action:z.literal('CONTINUE_AFTER_FAILURE'),eventRef:z.uuid()}).strict(),
])
const conflict=(message:string):never=>{throw new StudyCommandError(409,'STAGE_LOCKED',message)}
export function readDevelopmentDraft(child:TeacherNativeChild & {teacherDraftCipher:string|null}, parent:{id:string;windowSnapshot:unknown;enrollmentId:string;sessionKey:string;wave:string}) {
  const draft=draftSchema.parse(decryptUnifiedRuntimePayload(child.teacherDraftCipher!))
  const frozen=z.object({development:developmentAssignment}).parse(parent.windowSnapshot).development
  if (draft.childId!==child.id || draft.moduleId!==child.teacherModuleId || draft.definitionHash!==child.definitionHash ||
      draft.epoch!==child.attemptEpoch || child.teacherAttemptId!==parent.id || draft.assignment.attemptId!==parent.id || draft.assignment.caseId!==parent.sessionKey ||
      draft.moduleId!==parent.sessionKey || draft.assignment.wave!==parent.wave || draft.assignment.enrollmentId!==parent.enrollmentId ||
      draft.assignment.attemptEpoch!==child.attemptEpoch || canonicalHash(draft.assignment)!==canonicalHash(frozen)) return inconsistentFinal()
  return draft
}
const current=(source:DevelopmentLesson,draft:DevelopmentDraft)=>source.currentStage(draft.assignment,draft.records.map(r=>r.receipt))
export function developmentItem(source:DevelopmentLesson,draft:DevelopmentDraft) {
  const step=current(source,draft)
  const card=step?.kind==='MATERIAL'?[step.current,...step.revisitable].find(c=>c.cardId===(draft.pending?.currentCard??step.current.cardId)):null
  const item={itemId:step?.kind==='TASK'?step.task.itemId:step?.stepId??source.caseId+'-END',moduleId:source.caseId,type:step?.kind??'MODULE_END',
    currentStage:step?.kind??'END',stem:'本学习单元已结束',stimulusText:'',unlockedTeachingText:'',frames:[],confidenceOptions:[],
    options:[] as {optionId:string;text:string}[],responseFields:[] as {fieldId:string;prompt:string;maxUtf16Length:number}[],targetSeconds:0,allowSkip:true as const}
  if (!step) return item
  switch (step.kind) {
    case 'TASK': return {...item,type:step.task.type,stem:step.task.stem,stimulusText:step.task.stimulus,targetSeconds:step.task.targetSeconds,
      responseFields:[{fieldId:'text',prompt:step.task.recommendedCharacters,maxUtf16Length:step.task.maxCharacters}]}
    case 'INSTRUCTION': return {...item,stem:step.text}
    case 'STANDARD_FEEDBACK': return {...item,stem:'统一反馈',unlockedTeachingText:step.text}
    case 'EXEMPLARS': return {...item,stem:'本阶段范例',unlockedTeachingText:step.examples.map(e=>e.itemId+'\n'+e.text).join('\n\n')}
    case 'MATERIAL': {
      if (!card) return inconsistentFinal()
      return {...item,stem:card.title,stimulusText:card.text,options:[...step.revisitable,step.current].map(c=>({optionId:c.cardId,text:c.title}))}
    }
    case 'RESTUDY_PLAN': return {...item,stem:step.condition==='SELF'?'分配复习标记':'查看已分配的复习标记',
      stimulusText:'共有 '+step.tokenCount+' 枚标记，每卡最多 '+step.perCardMaximumTokens+' 枚，每枚计划 '+step.secondsPerToken+' 秒。',
      options:step.cards.map((c,i)=>({optionId:c.cardId,text:c.title+(step.assigned?'（'+step.assigned[i]+' 枚）':'')}))}
    case 'RESTUDY_CARD': return {...item,stem:step.card.title,stimulusText:step.card.text,targetSeconds:step.plannedSeconds}
  }
}
export function developmentDeliveryRef(draft:DevelopmentDraft,revision:number,item:ReturnType<typeof developmentItem>) {
  return teacherNativeDigest(canonicalHash(['teacher-development-presentation',draft.childId,draft.definitionHash,revision,item]))
}
export function developmentEvidence(source:DevelopmentLesson,draft:DevelopmentDraft) {
  return source.native.capture(draft.assignment,{...draft,teacherAttemptId:draft.assignment.attemptId},draft.records)
}
export function developmentFinal(source:DevelopmentLesson,draft:DevelopmentDraft,input:NativeFinal) {
  if (input.attemptEpoch!==draft.epoch || input.definitionHash!==draft.definitionHash) return inconsistentFinal()
  if (current(source,draft)) throw new StudyCommandError(409,'MODULES_PENDING','请先确认当前学习阶段或结束未完成的预约')
  return reconcileTeacherFinal(input,developmentEvidence(source,draft))
}
export function advanceDevelopment(source:DevelopmentLesson,draft:DevelopmentDraft,input:z.infer<typeof developmentInput>,at:string,t1EndedAt?:string|null) {
  const step=current(source,draft),item=developmentItem(source,draft)
  if (!step || input.nodeKey!==item.itemId) return conflict('请恢复当前学习阶段')
  const p=draft.pending??={presentedAt:null,text:'',allocation:[0,0,0,0,0,0],currentCard:step.kind==='MATERIAL'?step.current.cardId:
    step.kind==='RESTUDY_CARD'?step.card.cardId:null,cardPresented:false,since:null,stats:[],failure:null}
  if (input.action==='PRESENTED') {
    if (input.deliveryRef!==developmentDeliveryRef(draft,input.revision,item)) return conflict('请重新获取本阶段的投放凭据')
    if (p.presentedAt===null && draft.assignment.wave==='T2') p.observedT1End=t1EndedAt
    p.presentedAt??=at
    p.failure=null
    if (p.currentCard && !p.cardPresented) {
      const previous=p.stats.find(s=>s.cardId===p.currentCard)
      if (previous) previous.revisitCount++
      else p.stats.push({cardId:p.currentCard,activeVisibleMs:0,hiddenMs:0,
        revisitCount:draft.records.some(record=>record.observations?.some(s=>s.cardId===p.currentCard))?1:0})
      p.cardPresented=true
      p.since=at
    }
    return
  }
  if (input.action==='REPORT_DISPLAY_FAILURE' && step.kind==='TASK') {
    p.failure??={eventRef:randomUUID(),at,...(draft.assignment.wave==='T2'?{observedT1End:t1EndedAt}:{})}
    return
  }
  if (input.action==='CONTINUE_AFTER_FAILURE') {
    if (step.kind!=='TASK' || !p.failure || input.eventRef!==p.failure.eventRef) return conflict('请核对此题显示故障记录')
    draft.records.push({receipt:{stepId:step.stepId,action:'TECHNICAL_FAILURE',eventRef:p.failure.eventRef},presentedAt:p.presentedAt??p.failure.at,confirmedAt:at,
      displayFailure:{eventRef:p.failure.eventRef,reportedAt:p.failure.at,source:'PARTICIPANT_DISPLAY',displayedBeforeFailure:p.presentedAt!==null},
      ...(draft.assignment.wave==='T2'?{observedT1End:p.presentedAt?p.observedT1End:p.failure.observedT1End}:{})})
    draft.pending=null
    return
  }
  if (!p.presentedAt || p.failure || (p.currentCard && !p.cardPresented)) return conflict('请先呈现当前学习页面')
  if (input.action==='WRITE' && step.kind==='TASK' && input.text.length<=step.task.maxCharacters) {p.text=input.text;return}
  if (input.action==='SET_ALLOCATION' && step.kind==='RESTUDY_PLAN' && step.condition==='SELF') {p.allocation=input.allocation;return}
  if (input.action==='VIEW_CARD' && step.kind==='MATERIAL' && [step.current,...step.revisitable].some(c=>c.cardId===input.cardId)) {
    if (input.cardId!==p.currentCard) {p.currentCard=input.cardId;p.cardPresented=false;p.since=null}
    return
  }
  if (input.action==='TELEMETRY' && p.since && input.cardId===p.currentCard) {
    const s=p.stats.find(v=>v.cardId===input.cardId)
    if (!s || input.activeVisibleMs+input.hiddenMs>Date.parse(at)-Date.parse(p.since)) return conflict('可见时间超过本次卡片呈现时段')
    s.activeVisibleMs+=input.activeVisibleMs;s.hiddenMs+=input.hiddenMs;p.since=at
    return
  }
  let receipt:z.infer<typeof developmentReceipt>
  if (step.kind==='RESTUDY_PLAN') {
    if (input.action==='SKIP' && step.condition==='ASSIGNED') receipt={stepId:step.stepId,action:'SKIP_RESTUDY'}
    else if (input.action==='CONFIRM_PLAN') {
      if (step.condition==='SELF' && p.allocation.reduce((n,v)=>n+v,0)<step.tokenCount && !input.confirmUnused) return conflict('请确认未用的复习标记')
      receipt={stepId:step.stepId,action:'CONFIRM_PLAN',...(step.condition==='SELF'?{allocation:p.allocation,confirmUnused:input.confirmUnused}:{})}
    } else return conflict('请确认当前复习计划')
  } else {
    if (input.action!=='CONFIRM' && input.action!=='SKIP') return conflict('当前阶段不接受此操作')
    if (step.kind==='TASK' && input.action==='CONFIRM' && !p.text.trim()) return conflict('请输入作品或明确跳过')
    receipt={stepId:step.stepId,action:input.action==='CONFIRM'?'CONFIRMED':'SKIPPED'}
  }
  draft.records.push({receipt,presentedAt:p.presentedAt,confirmedAt:at,...(draft.assignment.wave==='T2'?{observedT1End:p.observedT1End}:{}),...(step.kind==='TASK' && receipt.action==='CONFIRMED'?{text:p.text}:{}),
    ...(p.stats.length?{observations:p.stats}:{}),...(input.action==='SKIP' && input.reason?{skipReason:input.reason}:{})})
  draft.pending=null
}
