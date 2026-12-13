import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import type { SituationalBranchSceneNode } from '../situational/situation-branching'
import { compileCaptureStages } from './evidence-module'
import { instructionStage, type EvidenceStage } from './evidence-stages'
import { confirmedEvidence, type ConfirmedStage } from './ordered-evidence'
import { compareTeacherInstants } from './wave-plan'
import type { DevelopmentLessonAssignment, DevelopmentLessonReceipt, DevelopmentLessonStep } from './learning-c'

type Task = Extract<DevelopmentLessonStep, {kind:'TASK'}>['task']
type Field = EvidenceStage['responseFields'][number]
const cards = ['R1','R2','R3','R4','R5','R6']
const disposition = ['CONFIRMED','SKIPPED']
const time = z.iso.datetime()
// Preserve fractional seconds when normalizing a historical database receipt with a UTC offset.
function utc(value:string) {
  const fraction=value.match(/\.(\d+)(?:Z|[+-]\d\d:\d\d)$/)?.[1]
  return new Date(value).toISOString().replace(/\.\d{3}Z$/,fraction?'.'+fraction+'Z':'Z')
}
function millisecondsBetween(start:string,end:string) {
  const submillisecond=(value:string)=>Number('0.'+(value.match(/\.(\d+)Z$/)?.[1].slice(3)||'0'))
  return Date.parse(end)-Date.parse(start)+submillisecond(end)-submillisecond(start)
}
const observation = z.object({cardId:z.string().min(1),activeVisibleMs:z.number().int().nonnegative(),
  hiddenMs:z.number().int().nonnegative(),revisitCount:z.number().int().nonnegative()}).strict()
export const developmentRecordSchema = z.object({presentedAt:time,confirmedAt:time,observedT1End:time.nullable().optional(),
  displayFailure:z.object({eventRef:z.uuid(),reportedAt:time,source:z.literal('PARTICIPANT_DISPLAY'),displayedBeforeFailure:z.boolean()}).strict().optional(),text:z.string().max(2000).optional(),
  observations:z.array(observation).min(1).max(3).optional(),skipReason:z.string().trim().min(1).max(160).optional()}).strict()
export type DevelopmentRecord = z.infer<typeof developmentRecordSchema> & {receipt:DevelopmentLessonReceipt}
const choice = (fieldId:string, values:string[]):Field => ({type:'CHOICE',fieldId,prompt:fieldId,required:true,
  options:values.map(optionId=>({optionId,text:optionId}))})
const written = (fieldId:string,maxLength:number):Field => ({type:'TEXT',fieldId,prompt:fieldId,maxLength})

export function compileDevelopmentNative(module:{moduleId:string;title:string}, tasks:Task[], materials:string[], contentHash:string,
  project:(assignment:DevelopmentLessonAssignment, history:readonly DevelopmentLessonReceipt[])=>DevelopmentLessonStep|null) {
  const {moduleId}=module
  const key=(local:string)=>moduleId+'-'+local
  const route=(card:string)=>card==='END_REVIEW'?tasks[4].itemId:key('RESTUDY-'+card)
  const transitions=new Map<string,SituationalBranchSceneNode['transition']>()
  const stages=[instructionStage(moduleId,module.title)]
  function decision(nodeKey:string,fieldId:string,branches:[string,string][]) {
    transitions.set(nodeKey,{type:'DECISION',channelKey:fieldId,branches:branches.map(([optionKey,nextNodeKey])=>({optionKey,nextNodeKey}))})
    return choice(fieldId,branches.map(([value])=>value))
  }
  const entry=stages[0]
  entry.responseFields.push(decision(entry.nodeKey,'visit',['T1_SELF','T1_ASSIGNED','T2_SELF','T2_ASSIGNED'].map(visit=>
    [visit,visit.startsWith('T1')?key('INSTRUCTION'):tasks[6].itemId])),written('assignmentRef',900))
  function stage(nodeKey:string,stageId:string,fields:Field[],targetSeconds=0) {
    stages.push({nodeKey,itemId:nodeKey,stageId,stem:stageId,itemTargetSeconds:targetSeconds,responseFields:fields})
  }
  function task(t:Task) {
    stage(t.itemId,'TASK',[choice('disposition',[...disposition,'TECHNICAL_FAILURE']),written('text',t.maxCharacters),written('dispositionDetail',160),
      ...(t.itemId===tasks[6].itemId || t.itemId===tasks[7].itemId?[written('elapsedHours',40)]:[])],t.targetSeconds)
  }
  function reading(nodeKey:string,id:string,telemetry=false) {
    stage(nodeKey,id,[choice('disposition',disposition),written('skipReason',160),...(telemetry?[written('telemetry',1200)]:[])])
  }
  reading(key('INSTRUCTION'),'INSTRUCTION')
  tasks.slice(0,2).forEach(task)
  materials.forEach(id=>reading(id,'MATERIAL',true))
  tasks.slice(2,4).forEach(task)
  for (const id of ['STANDARD_FEEDBACK','BASELINE_EXEMPLARS','NEAR_EXEMPLARS']) reading(key(id),id)
  const reviewDecision=(nodeKey:string,choices:string[])=>decision(nodeKey,'next',[...choices,'END_REVIEW'].map(card=>[card,route(card)]))
  const plan=key('RESTUDY_PLAN')
  stage(plan,'RESTUDY_PLAN',[reviewDecision(plan,cards),written('allocation',40),written('skipReason',160)])
  for (const [i,card] of cards.entries()) {
    const nodeKey=key('RESTUDY-'+card)
    const successors=[...cards.slice(i+1),'END_REVIEW']
    const advance=decision(nodeKey,'advance',disposition.flatMap(action=>
      successors.map((target):[string,string]=>[action+'_'+target,route(target)])))
    stage(nodeKey,'RESTUDY_CARD',[advance,written('telemetry',1200),written('skipReason',160)])
  }
  tasks.slice(4).forEach(task)
  transitions.set(tasks[5].itemId,{type:'NEXT',nextNodeKey:key('END')})
  const native=compileCaptureStages(module,stages,contentHash,true,transitions)

  function capture(assignment:DevelopmentLessonAssignment, session:{teacherAttemptId:string;childId:string;epoch:number;definitionHash:string;acknowledgedAt:string},
    records:readonly DevelopmentRecord[]) {
    if (assignment.attemptId!==session.teacherAttemptId || assignment.attemptEpoch!==session.epoch ||
        native.runtime.sourceDefinitionHash!==session.definitionHash) throw new Error('Lesson session identity mismatch')
    const steps:ConfirmedStage[]=[], history:DevelopmentLessonReceipt[]=[]
    let current=project(assignment,history)
    let lastAt=time.parse(session.acknowledgedAt)
    for (const {receipt,...raw} of records) {
      const record=developmentRecordSchema.parse(raw), presented=record.presentedAt, confirmed=record.confirmedAt
      if (!current || compareTeacherInstants(presented,lastAt)<0 || compareTeacherInstants(confirmed,presented)<0) throw new Error('Lesson evidence outside the current stage')
      const step=current
      if (record.displayFailure) {
        const f=record.displayFailure
        if (receipt.action!=='TECHNICAL_FAILURE' || f.eventRef!==receipt.eventRef ||
            compareTeacherInstants(f.reportedAt,presented)<0 || compareTeacherInstants(f.reportedAt,confirmed)>0 ||
            (!f.displayedBeforeFailure && compareTeacherInstants(presented,f.reportedAt)!==0)) throw new Error('Inconsistent reported display failure')
      }
      if (record.observedT1End!==undefined && (assignment.wave!=='T2' || step.kind!=='TASK')) throw new Error('Unexpected prior lesson end')
      history.push(receipt)
      current=project(assignment,history)
      const nextCard=current?.kind==='RESTUDY_CARD'?current.card.cardId:'END_REVIEW'
      const fields:ConfirmedStage['fields']=[]
      const add=(fieldId:string,value:string|null)=>{fields.push({fieldId,value})}
      let nodeKey:string
      if (record.skipReason!==undefined && receipt.action!=='SKIPPED' && receipt.action!=='SKIP_RESTUDY') throw new Error('Skip reason without a skip')
      if (record.text!==undefined && (step.kind!=='TASK' || receipt.action!=='CONFIRMED')) throw new Error('Unexpected lesson response')
      if (record.observations) {
        const allowed=step.kind==='RESTUDY_CARD'?[step.card.cardId]:step.kind==='MATERIAL'?[step.current,...step.revisitable].map(c=>c.cardId):[]
        const stats=record.observations
        if (new Set(stats.map(s=>s.cardId)).size!==stats.length || stats.some(s=>!allowed.includes(s.cardId)) ||
            stats.reduce((n,s)=>n+s.activeVisibleMs+s.hiddenMs,0)>millisecondsBetween(presented,confirmed)) throw new Error('Invalid lesson card observations')
        add('telemetry',JSON.stringify(stats))
      }
      if (step.kind==='RESTUDY_PLAN') {
        nodeKey=plan
        add('next',nextCard)
        const amounts=receipt.action==='CONFIRM_PLAN'?(step.condition==='SELF'?receipt.allocation:step.assigned):null
        add('allocation',amounts?step.condition+'_'+amounts.join(''):'ASSIGNED_SKIP')
      } else if (step.kind==='TASK') {
        nodeKey=step.task.itemId
        if (receipt.action==='CONFIRMED' && (!record.text?.trim() || record.text.length>step.task.maxCharacters)) throw new Error('Invalid confirmed lesson text')
        add('disposition',receipt.action)
        if (receipt.action==='TECHNICAL_FAILURE') {
          add('dispositionDetail',receipt.eventRef)
          fields.push({fieldId:'text',value:null,missingReason:'TECHNICAL_FAILURE'})
        } else add('text',record.text??null)
      } else {
        if (step.kind==='RESTUDY_CARD') {
          nodeKey=key('RESTUDY-'+step.card.cardId)
          add('advance',receipt.action+'_'+nextCard)
        } else {
          add('disposition',receipt.action)
          if (step.kind==='MATERIAL') nodeKey=step.current.cardId
          else if (step.kind==='EXEMPLARS') nodeKey=key(step.examples[0].itemId===tasks[0].itemId?'BASELINE_EXEMPLARS':'NEAR_EXEMPLARS')
          else nodeKey=key(step.kind)
        }
      }
      if (record.skipReason!==undefined) add(step.kind==='TASK'?'dispositionDetail':'skipReason',record.skipReason)
      steps.push({nodeKey,presentedAt:record.presentedAt,confirmedAt:record.confirmedAt,fields})
      lastAt=confirmed
    }
    if (current) throw new Error('Unfinished development lesson')
    const draft={...session,moduleId,entryResponse:'ACKNOWLEDGED' as const}
    let priorCase = null
    if (assignment.wave==='T2') {
      const start=assignment.t1Start, began=utc(start.startedAt), end=start.endedAt?utc(start.endedAt):null
      if (compareTeacherInstants(began,session.acknowledgedAt)>0 || (end!==null && (compareTeacherInstants(end,began)<0 ||
          compareTeacherInstants(end,session.acknowledgedAt)>0))) throw new Error('Inconsistent T1 and T2 case times')
      priorCase={attemptId:start.attemptId,attemptEpoch:start.attemptEpoch,startedAt:start.startedAt,endedAt:start.endedAt??null}
      for (const [i,step] of steps.entries()) {
        const observed=records[i].observedT1End
        const observedEnd=observed===undefined?end:observed
        if ((end!==null && (!observedEnd || compareTeacherInstants(end,observedEnd)!==0)) ||
            (observedEnd!==null && (compareTeacherInstants(observedEnd,began)<0 || compareTeacherInstants(observedEnd,step.presentedAt)>0))) {
          throw new Error('Inconsistent case end at delayed task presentation')
        }
        if (observedEnd!==null) step.fields.push({fieldId:'elapsedHours',value:String(millisecondsBetween(observedEnd,step.presentedAt)/3_600_000)})
      }
    }
    const assignmentRef=JSON.stringify({digest:canonicalHash(assignment),priorCase})
    const evidence=confirmedEvidence(native,draft,steps,[{fieldId:'visit',value:assignment.wave+'_'+assignment.condition},
      {fieldId:'assignmentRef',value:assignmentRef}])
    if (native.currentStage(evidence.capture.events,evidence.capture.unansweredReasons)!==null) throw new Error('Unfinished native lesson')
    return evidence
  }
  return {...native,capture}
}
