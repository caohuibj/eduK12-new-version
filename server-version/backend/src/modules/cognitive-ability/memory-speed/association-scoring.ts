import {
  activeAssociationPhases, associationObservationPhases, validateAssociationState, type AssociationObservationPhase,
} from './administration'
import type { MemorySpeedForm, MemorySpeedMaterialOf } from './materials'
import { emptyMemorySpeedStatusCounts, type indexMemorySpeedObservations } from './observations'
import { memorySpeedError } from './protocol'

type Lookup = ReturnType<typeof indexMemorySpeedObservations>

export function scoreAssociation(
  form: MemorySpeedForm,
  lookup: Lookup,
  association?: { attemptId: string; state: unknown },
) {
  const state = association ? validateAssociationState(form, association.attemptId, association.state) : null
  const counts = emptyMemorySpeedStatusCounts()
  const items = form.items as readonly MemorySpeedMaterialOf<'association'>[]
  const summarize = (phase: AssociationObservationPhase) => {
    let correct = 0
    let pending = false
    const validItemIds: string[] = []
    const phaseIndex = activeAssociationPhases.indexOf(phase)
    const complete = state?.completedPhases.includes(phase) ?? false
    const delayInvalid = phase === 'delayed' && state?.delayStatus === 'INVALID_PROTOCOL'
    for (const item of items) {
      const row = lookup(item.itemId, phase)
      if (row && (!state || (!complete && state.phase !== phase))) {
        memorySpeedError('Association observation is outside the verified phase path')
      }
      if (row?.presentedAtMs !== undefined && state && (
        row.presentedAtMs < state.enteredPhaseTimesMs[phaseIndex]
        || (complete && row.presentedAtMs > state.enteredPhaseTimesMs[phaseIndex + 1])
      )) {
        memorySpeedError('Association presentation is outside the verified phase window')
      }
      const status = row?.status === 'VALID' && delayInvalid ? 'INVALID_PROTOCOL' : row?.status ?? 'NOT_PRESENTED'
      counts[status] += 1
      if (status === 'PENDING_RATING') pending = true
      if (row?.status !== 'VALID' || delayInvalid) continue
      if (!state || !complete || row.presentedAtMs === undefined || row.responseAtMs === undefined
        || row.responseAtMs > state.enteredPhaseTimesMs[phaseIndex + 1]) {
        memorySpeedError('Association scoring requires a response from a completed server-timed phase')
      }
      const oral = form.protocol.mode === 'oral-meaning' && phase !== 'recognition'
      if (oral && row.response.kind === 'association-rated') {
        correct += Number(row.response.correct)
      } else if (!oral && row.response.kind === 'association') {
        const choices = phase === 'recognition' ? item.recognitionChoices : item.recallChoices
        const selectedId = row.response.responseId
        if (!choices?.some(choice => choice.meaningId === selectedId)) memorySpeedError('Association response does not match a frozen alternative')
        correct += Number(selectedId === item.meaningId)
      } else {
        memorySpeedError('Association response conflicts with the frozen examiner or choice protocol')
      }
      validItemIds.push(item.itemId)
    }
    const validTrials = validItemIds.length
    return {
      validItemIds,
      publicScore: {
        phase, status: delayInvalid ? 'INVALID_PROTOCOL' as const : pending ? 'PENDING_RATING' as const
          : validTrials ? 'VALID' as const : state?.phase === 'withdrawn' ? 'WITHDRAWN' as const : 'NOT_PRESENTED' as const,
        correct: validTrials ? correct : null, validTrials, rate: validTrials ? correct / validTrials : null,
        complete: validTrials === items.length,
      },
    }
  }
  const [first, second, third, immediate, delayed, recognition] = associationObservationPhases.map(summarize)
  const change = (earlier: typeof first, later: typeof first) => {
    if (earlier.publicScore.rate === null || later.publicScore.rate === null
      || earlier.validItemIds.length !== later.validItemIds.length
      || earlier.validItemIds.some((itemId, index) => itemId !== later.validItemIds[index])) return null
    return later.publicScore.rate - earlier.publicScore.rate
  }
  const elapsed = state?.delayStartedAtMs != null && state.immediateCompletedAtMs != null ? state.delayStartedAtMs - state.immediateCompletedAtMs : null
  return {
    raw: {
      kind: 'association' as const, mode: form.protocol.mode,
      training: [first.publicScore, second.publicScore, third.publicScore],
      immediate: immediate.publicScore, delayed: delayed.publicScore, recognition: recognition.publicScore,
      learningGain: change(first, third), retentionDifference: change(immediate, delayed), actualDelayMs: elapsed,
    },
    counts,
    flags: { delayInvalid: state?.delayStatus === 'INVALID_PROTOCOL' },
  }
}
