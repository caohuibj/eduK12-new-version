import { canonicalHash } from '../assessment-runtime/canonical'
import type { FrozenSituationalRuntimeSnapshotV1 } from '../assessment-runtime/situational-runtime-snapshot'
import type { SituationalResponse } from '../situational/situation-scoring'
import { beginTeacherCapture, inconsistentFinal, reconcileTeacherFinal, type NativeFinal } from './module-native-evidence'
import { advanceFixedDraft, fixedDraftInput } from './native-fixed-draft'
import type { TeacherNativeDraft } from './native-host'
import type { FixedChoiceModule } from './release.manifest'
import { StudyCommandError } from './study-service'

// B allows returning to any earlier item. Only a forward confirmation commits edited values.
export function revisableChoiceFormFinal(module: FixedChoiceModule, draft: TeacherNativeDraft, snapshot: FrozenSituationalRuntimeSnapshotV1, input: NativeFinal) {
  return reconcileTeacherFinal(input, revisableChoiceEvidence(module, draft, snapshot, input))
}

export function revisableChoiceEvidence(module: FixedChoiceModule, draft: TeacherNativeDraft, snapshot: Pick<FrozenSituationalRuntimeSnapshotV1,'definition'|'definitionHash'>, input: Pick<NativeFinal,'definitionHash'|'attemptEpoch'>) {
  if (module.scenario !== 'B') return inconsistentFinal()
  if (draft.index !== module.items.length) throw new StudyCommandError(409, 'MODULES_PENDING', '请先完成当前题目或明确跳过')
  const evidence = beginTeacherCapture(module.moduleId, draft, snapshot, input)
  const state: TeacherNativeDraft = { ...draft, items: {}, index: 0, history: [] }
  const current = new Map<string, SituationalResponse>()
  const revisions = new Map<string, number>()
  const changedConfidencePairing = new Set<string>()

  function confirm(nodeKey: string, channelKey: string, value: string | null, at: string) {
    const pair = nodeKey + ':' + channelKey
    const old = current.get(pair)
    const context = { nodeKey, channelKey, historyIdentity: evidence.history(nodeKey), relativeTimeMs: evidence.relative(at) }
    if (value === null) {
      if (old) {
        evidence.capture.events.push({ ...context, type: 'RESPONSE_INVALIDATED' })
        current.delete(pair)
      }
      return
    }
    if (old?.responseValue === value) return
    const previous = revisions.get(pair) ?? 0
    const responseRevision = previous + 1
    revisions.set(pair, responseRevision)
    current.set(pair, { sceneKey: nodeKey, channelKey, responseValue: value, historyIdentity: context.historyIdentity, responseRevision, answeredAt: at })
    evidence.capture.events.push({ ...context, type: previous ? 'RESPONSE_CHANGED' : 'RESPONSE_FIRST_COMMITTED', responseValue: value, responseRevision })
  }

  for (const { at, ...action } of draft.history) {
    const firstExposure = action.action === 'PRESENTED' && !state.items[action.nodeKey]
    if (action.action === 'SELECT' && action.optionId !== state.items[action.nodeKey]?.optionId && current.has(action.nodeKey + ':confidence')) {
      changedConfidencePairing.add(action.nodeKey)
    }
    advanceFixedDraft(module, state, fixedDraftInput.parse({ ...action, revision: 1 }), at)
    if (firstExposure) evidence.expose(action.nodeKey, at)
    if (action.action === 'CONTINUE' || action.action === 'SKIP') {
      const item = state.items[action.nodeKey]
      confirm(action.nodeKey, 'answer', item.optionId, at)
      // A confidence number reconfirmed for a different choice is new evidence even when numerically equal.
      if (changedConfidencePairing.delete(action.nodeKey)) confirm(action.nodeKey, 'confidence', null, at)
      confirm(action.nodeKey, 'confidence', item.confidence === null ? null : 'c' + item.confidence, at)
    }
  }
  if (state.index !== draft.index || canonicalHash(state.items) !== canonicalHash(draft.items)) return inconsistentFinal()
  for (const item of module.items) {
    const saved = state.items[item.itemId]
    if (!saved?.answerConfirmedAt) return inconsistentFinal()
    if (saved.skipped) evidence.capture.unansweredReasons!.push({ nodeKey: item.itemId, channelKey: 'answer', reason: 'PARTICIPANT_SKIPPED' })
  }
  evidence.responses.push(...current.values())
  return evidence
}
