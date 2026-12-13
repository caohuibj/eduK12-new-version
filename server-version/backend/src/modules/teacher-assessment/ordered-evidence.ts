import type { compileCaptureStages } from './evidence-module'
import { beginTeacherCapture } from './module-native-evidence'

type OrderedSource = Pick<ReturnType<typeof compileCaptureStages>, 'moduleId' | 'runtime' | 'definition' | 'currentStage'>
export type ConfirmedStage = {nodeKey:string; presentedAt:string; confirmedAt:string; fields:{fieldId:string;value:string|null;missingReason?:'TECHNICAL_FAILURE'}[]}

// Only confirmed, server-held steps advance a frozen path. A null field carries the recorded disposition for that administered opportunity.
export function confirmedEvidence(source: OrderedSource, draft: Parameters<typeof beginTeacherCapture>[1], steps: ConfirmedStage[],
  entryFields: {fieldId:string;value:string}[] = []) {
  const identity = { definition:source.definition, definitionHash:source.runtime.sourceDefinitionHash }
  const choices = steps.flatMap(step=>step.fields.flatMap(field=>field.value===null?[]:[
    {sceneKey:step.nodeKey,channelKey:field.fieldId,responseValue:field.value,responseRevision:1}]))
  const entry = source.moduleId+'-ENTRY'
  choices.push(...entryFields.map(f=>({sceneKey:entry,channelKey:f.fieldId,responseValue:f.value,responseRevision:1})))
  const evidence = beginTeacherCapture(source.moduleId,draft,identity,{definitionHash:draft.definitionHash,attemptEpoch:draft.epoch},choices)
  const confirm=(nodeKey:string,at:string)=>evidence.capture.events.push({type:'NODE_CONFIRMED',nodeKey,
    historyIdentity:evidence.history(nodeKey),relativeTimeMs:evidence.relative(at)})
  const ordered=Boolean(source.definition.flow.confirmationOrder)
  for (const field of entryFields) evidence.commit(entry,field.fieldId,field.value,draft.acknowledgedAt)
  if (ordered) confirm(entry,draft.acknowledgedAt)
  for (const step of steps) {
    evidence.expose(step.nodeKey,step.presentedAt)
    for (const field of step.fields) {
      if (field.value===null) evidence.capture.unansweredReasons!.push({nodeKey:step.nodeKey,channelKey:field.fieldId,reason:field.missingReason??'PARTICIPANT_SKIPPED'})
      else evidence.commit(step.nodeKey,field.fieldId,field.value,step.confirmedAt)
    }
    if (ordered) confirm(step.nodeKey,step.confirmedAt)
  }
  return evidence
}

export function orderedEvidence(source: OrderedSource, draft: Parameters<typeof beginTeacherCapture>[1], steps: ConfirmedStage[]) {
  const evidence=confirmedEvidence(source,draft,steps)
  const stage=source.currentStage(evidence.capture.events,evidence.capture.unansweredReasons)
  return {evidence,stage}
}
