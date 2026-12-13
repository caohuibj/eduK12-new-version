import type { FrozenSituationalRuntimeSnapshotV1 } from '../assessment-runtime/situational-runtime-snapshot'
import type { TeacherNativeDraft } from './native-host'
import type { FixedChoiceModule } from './release.manifest'
import { beginTeacherCapture, inconsistentFinal, reconcileTeacherFinal, type NativeFinal } from './module-native-evidence'
import { StudyCommandError } from './study-service'

// A and C freeze each item when the participant leaves it. Use the encrypted native draft for its evidence.
export function lockedChoiceFormFinal(module:FixedChoiceModule,draft:TeacherNativeDraft,snapshot:FrozenSituationalRuntimeSnapshotV1,input:NativeFinal) {
  return reconcileTeacherFinal(input, lockedChoiceEvidence(module,draft, snapshot, input))
}

export function lockedChoiceEvidence(module:FixedChoiceModule,draft:TeacherNativeDraft, snapshot: Pick<FrozenSituationalRuntimeSnapshotV1,'definition'|'definitionHash'>, input: Pick<NativeFinal,'definitionHash'|'attemptEpoch'>) {
  if (module.scenario!=='C' && module.scenario!=='A') throw new StudyCommandError(409,'NATIVE_SUBMISSION_PENDING','本模块尚未接入原生交卷')
  if (draft.index!==module.items.length) throw new StudyCommandError(409,'MODULES_PENDING','请先完成当前题目或明确跳过')
  // Staged A items bind the next exposure to every preceding confirmed choice.
  const choices=module.items.flatMap(item=>{
    const answer=draft.items[item.itemId]?.optionId
    return answer?[{sceneKey:item.itemId,channelKey:'answer',responseValue:answer,responseRevision:1}]:[]
  })
  const evidence=beginTeacherCapture(module.moduleId,draft,snapshot,input,choices)
  const {capture,expose,commit,stageEvent}=evidence
  const explicitSkips=new Set(draft.history.filter(e=>e.action==='SKIP').map(e=>e.nodeKey))
  for (const item of module.items) {
    const saved=draft.items[item.itemId]
    if (!saved?.answerConfirmedAt) return inconsistentFinal()
    const node=item.itemId, staged=module.scenario==='A' && Boolean(item.confidencePrompt)
    expose(node,saved.presentedAt)
    if (saved.skipped) {
      if (saved.optionId!==null || saved.confidence!==null) return inconsistentFinal()
      capture.unansweredReasons!.push({nodeKey:node,channelKey:'answer',reason:'PARTICIPANT_SKIPPED'})
    } else if (saved.optionId) {
      commit(node,'answer',saved.optionId,saved.answerConfirmedAt,staged?'answer':undefined)
    } else return inconsistentFinal()
    if (staged) stageEvent(node,'answer','STAGE_CONFIRMED',saved.answerConfirmedAt)
    const offered=item.binary && item.confidencePrompt && saved.optionId && saved.optionId!=='DONT_KNOW'
    if (!offered) {
      if (saved.confidencePresentedAt || saved.confidence!==null) return inconsistentFinal()
      continue
    }
    if (!saved.confidencePresentedAt) return inconsistentFinal()
    if (staged) stageEvent(node,'confidence','PROBE_EXPOSED',saved.confidencePresentedAt)
    if (saved.confidence!==null) commit(node,'confidence','c'+saved.confidence,saved.updatedAt,staged?'confidence':undefined)
    if (staged && saved.confidence===null && explicitSkips.has(node)) capture.unansweredReasons!.push({nodeKey:node,channelKey:'confidence',reason:'PARTICIPANT_SKIPPED'})
    if (staged) stageEvent(node,'confidence','STAGE_CONFIRMED',saved.updatedAt)
  }
  return evidence
}
