import type { FrozenSituationalRuntimeSnapshotV1 } from '../assessment-runtime/situational-runtime-snapshot'
import type { NativeStoryboard, StoryboardDraft } from './storyboard-native'
import { beginTeacherCapture, inconsistentFinal, reconcileTeacherFinal, type NativeFinal } from './module-native-evidence'
import { StudyCommandError } from './study-service'

export function storyboardFinal(source:NativeStoryboard,draft:StoryboardDraft,snapshot:FrozenSituationalRuntimeSnapshotV1,input:NativeFinal) {
  return reconcileTeacherFinal(input, storyboardEvidence(source,draft, snapshot, input))
}

export function storyboardEvidence(source:NativeStoryboard,draft:StoryboardDraft, snapshot: Pick<FrozenSituationalRuntimeSnapshotV1,'definition'|'definitionHash'>, input: Pick<NativeFinal,'definitionHash'|'attemptEpoch'>) {
  if (draft.index!==source.boards.length) throw new StudyCommandError(409,'MODULES_PENDING','请先完成当前案例或明确跳过')
  const evidence=beginTeacherCapture('B-OBS',draft,snapshot,input)
  for (const board of source.boards) {
    const saved=draft.items[board.itemId],node=board.itemId+'-RESPONSE'
    if (!saved?.confirmedAt) return inconsistentFinal()
    evidence.expose(node,saved.presentedAt)
    for (const field of board.responseFields) {
      const value=saved.fields[field.id]
      const invalid=saved.technicalFields?.includes(field.id)
      if (invalid || saved.skippedFields.includes(field.id)) {
        if (value?.trim() || (invalid && (!saved.assetFailure || saved.skippedFields.includes(field.id)))) return inconsistentFinal()
        evidence.capture.unansweredReasons!.push({nodeKey:node,channelKey:field.id,reason:invalid?'TECHNICAL_FAILURE':'PARTICIPANT_SKIPPED'})
      } else {
        if (!value?.trim() || value.length>field.maxLength) return inconsistentFinal()
        evidence.commit(node,field.id,value,saved.confirmedAt)
      }
    }
  }
  return evidence
}
