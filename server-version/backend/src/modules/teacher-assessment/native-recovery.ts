import type { SituationalResponse } from '../situational/situation-scoring'
import type { deliveryFor } from './attempt-delivery'
import { canonicalHash } from '../assessment-runtime/canonical'
import { teacherNativeDigest } from './native-host'
import { developmentEvidence } from './development-draft'
import { writtenProgress } from './written-draft'
import { selfReportEvidence } from './self-report-draft'
import { learningProgress } from './learning-draft'
import { dynamicProgress } from './dynamic-draft'
import { lockedChoiceEvidence } from './fixed-form-final'
import type { TeacherNativeChild } from './native-host'
import { revisableChoiceEvidence } from './revisable-choice-final'
import { storyboardEvidence } from './storyboard-final'

const values = (rows: SituationalResponse[]) => rows.map(({sceneKey,channelKey,responseValue})=>({sceneKey,channelKey,responseValue}))

// The authenticated participant can finish after losing browser state. Only confirmed raw responses are recoverable.
export function teacherDraftForRecovery(current:Awaited<ReturnType<typeof deliveryFor>>,child:TeacherNativeChild) {
  const {draft,boardDraft,pathDraft,lessonDraft,selfReportDraft,writtenDraft,developmentDraft,item,currentNodeKey,slot}=current
  const base={nativeAttemptId:child.id,nativeDraftRevision:child.teacherDraftRevision,currentNodeKey,currentStage:item.currentStage}
  if (developmentDraft && slot.development) {
    const p=developmentDraft.pending
    const stage=slot.development.currentStage(developmentDraft.assignment,developmentDraft.records.map(r=>r.receipt))
    return {...base,presented:Boolean(p?.presentedAt && !p.failure && (!p.currentCard || p.cardPresented)),text:p?.text??'',
      ...(stage?.kind==='RESTUDY_PLAN'?{condition:stage.condition,
        allocation:stage.assigned??p?.allocation??stage.cards.map(()=>0)}:{}),
      currentCard:p?.currentCard??null,displayFailureRef:p?.failure?.eventRef??null,
      ...(item.currentStage==='END'?{confirmedResponses:values(developmentEvidence(slot.development,developmentDraft).responses)}:{})}
  }
  if (writtenDraft && slot.written) {
    const p=writtenDraft.pending
    return {...base,presented:Boolean(p?.presentedAt && !p.needsRedisplay),fields:p?.fields??{},needsRedisplay:p?.needsRedisplay??false,
      draftHash:teacherNativeDigest(canonicalHash(writtenDraft)),
      ...(item.currentStage==='END'?{confirmedResponses:values(writtenProgress(slot.written,writtenDraft).evidence.responses)}:{})}
  }
  if (selfReportDraft && slot.selfReport) {
    const saved=selfReportDraft.items[item.itemId]
    const ended=item.currentStage==='END'
    const evidence=ended?selfReportEvidence(slot.selfReport,selfReportDraft,{definitionHash:child.definitionHash,attemptEpoch:child.attemptEpoch}):null
    return {...base,presented:selfReportDraft.version===5 && item.currentStage==='TOPICS'?Boolean(selfReportDraft.topicsPresentedAt):Boolean(saved),optionId:saved?.optionId??null,
      ...(selfReportDraft.version===5 && (item.currentStage==='TOPICS' || ended)?{selectedTopics:[...selfReportDraft.selectedTopics]}:{}),
      ...(evidence?{confirmedResponses:values(evidence.responses)}:{})}
  }
  if (lessonDraft && slot.learning) {
    const {stage,evidence,review,field}=learningProgress(slot.learning,lessonDraft)
    const pending=lessonDraft.pending, saved=field?pending?.fields[field.fieldId]:undefined
    return {...base,presented:!pending?.needsRedisplay && (review?Boolean(pending?.reviewPresentedAt):Boolean(saved)),value:saved?.value??null,
      skipped:saved?.skipped??false,needsRedisplay:pending?.needsRedisplay??false,
      displayFailureRef:pending?.needsRedisplay?pending.displayFailure?.eventRef??null:null,...(stage?{}:{confirmedResponses:values(evidence.responses)})}
  }
  if (pathDraft && slot.dynamic) return {...base,presented:Boolean(pathDraft.pending),optionId:pathDraft.pending?.optionId??null,
    confirmedResponses:values(dynamicProgress(slot.dynamic,pathDraft).evidence.responses)}
  const identity={definitionHash:child.definitionHash,attemptEpoch:child.attemptEpoch}
  if (boardDraft && slot.storyboard) {
    const saved=boardDraft.items[item.itemId]
    const confirmedResponses=item.currentStage==='END'?values(storyboardEvidence(slot.storyboard,boardDraft,{...identity,definition:slot.storyboard.definition},identity).responses):undefined
    return {...base,presented:Boolean(saved),renderMode:saved?.renderMode??null,fields:saved?.fields??{},...(confirmedResponses?{confirmedResponses}:{})}
  }
  if (!draft || !slot.fixed) throw new Error('Missing bound teacher native draft')
  const saved=draft.items[item.itemId]
  const build=slot.fixed.source.scenario==='B'?revisableChoiceEvidence:lockedChoiceEvidence
  const confirmedResponses=item.currentStage==='END'?values(build(slot.fixed.source,draft,{...identity,definition:slot.fixed.definition},identity).responses):undefined
  return {...base,presented:item.currentStage==='CONFIDENCE'?Boolean(saved?.confidencePresentedAt):saved!==undefined,
    optionId:saved?.optionId??null,confidence:saved?.confidence??null,skipped:saved?.skipped??false,...(confirmedResponses?{confirmedResponses}:{})}
}
