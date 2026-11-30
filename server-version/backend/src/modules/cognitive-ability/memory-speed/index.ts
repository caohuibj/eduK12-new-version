import type { MemorySpeedForm } from './materials'
import { indexMemorySpeedObservations } from './observations'
import { scoreAssociation } from './association-scoring'
import { scoreSequences, scoreSpatial } from './span-scoring'
import { scoreCancellation, scoreCodingOrSearch, scoreNaming } from './speed-scoring'
import { memorySpeedError } from './protocol'

export * from './protocol'
export * from './materials'
export * from './administration'
export * from './observations'
export * from './auditory-candidates'

/**
 * Deterministic server-side recomputation from a trusted frozen form and resolved administration
 * receipts. No source content, answers, ratings, or timestamps are exposed in the report model.
 */
export function scoreMemorySpeed(input: {
  form: MemorySpeedForm
  observations: readonly unknown[]
  timing?: unknown
  association?: { attemptId: string; state: unknown }
}) {
  const { form, observations, timing, association } = input
  const { taskId } = form.protocol
  if (association && taskId !== 'T24') memorySpeedError('Association state cannot be supplied to an unrelated task')
  if (timing && !['T19', 'T20', 'T21', 'T22', 'T23'].includes(taskId)) memorySpeedError('Task does not use a speed window')
  const lookup = indexMemorySpeedObservations(form.items, observations, taskId === 'T24')
  const result = taskId === 'T18' ? scoreSpatial(form, lookup)
    : taskId === 'T19' || taskId === 'T20' ? scoreCodingOrSearch(form, lookup, timing)
    : taskId === 'T21' ? scoreCancellation(form, lookup, timing)
    : taskId === 'T22' || taskId === 'T23' ? scoreNaming(form, lookup, timing)
    : taskId === 'T24' ? scoreAssociation(form, lookup, association)
    : scoreSequences(form, lookup)
  return {
    taskId,
    formHash: form.formHash,
    raw: result.raw,
    scaled: null,
    referenceMode: 'none' as const,
    quality: { statuses: result.counts, flags: result.flags },
  }
}
export type MemorySpeedReport = ReturnType<typeof scoreMemorySpeed>
