import { z } from 'zod'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import type { MathCoreTask } from './core-materials'

const trial = z.object({
  itemId: z.string(),
  outcome: z.enum(['ANSWERED', 'SKIPPED', 'TIMEOUT', 'INTERRUPTED', 'NOT_TAUGHT']),
  choice: z.enum(['A', 'B', 'C']).nullable(),
  elapsedMs: z.number().int().nonnegative().nullable(),
}).strict().refine(row => (row.outcome === 'ANSWERED') === (row.choice !== null))
export type MathCoreTrial = z.input<typeof trial>

/** Only formal items for the bound version enter the denominator. Missing responses remain null. */
export function scoreMathCore(task: MathCoreTask, input: readonly MathCoreTrial[]) {
  const rows = z.array(trial).max(8).parse(input)
  const byId = new Map(rows.map(row => [row.itemId, row]))
  if (byId.size !== rows.length || rows.some(row => !task.items.some(item => item.item_id === row.itemId)))
    throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  const facts = task.items.map(item => {
    const row = byId.get(item.item_id)
    return {
      itemId: item.item_id, facet: item.facet,
      correct: row?.choice ? row.choice === item.answer_key : null,
      outcome: row?.outcome ?? 'NOT_PRESENTED' as const,
      elapsedMs: row?.elapsedMs ?? null,
    }
  })
  const summarize = (group: typeof facts, minimum: number) => {
    const valid = group.filter(row => row.correct !== null).length
    const correct = group.filter(row => row.correct === true).length
    return { valid, correct, planned: group.length, accuracy: valid >= minimum ? correct / valid : null }
  }
  const elapsed = facts.flatMap(row => row.correct === true && row.elapsedMs !== null ? [row.elapsedMs] : []).sort((a, b) => a - b)
  const middle = Math.floor(elapsed.length / 2)
  const medianCorrectMs = !elapsed.length ? null
    : elapsed.length % 2 ? elapsed[middle] : (elapsed[middle] + elapsed[middle - 1]) / 2
  const overall = summarize(facts, 6)
  return {
    ...overall, medianCorrectMs, presented: rows.filter(row => row.outcome !== 'NOT_TAUGHT').length,
    notTaught: facts.filter(row => row.outcome === 'NOT_TAUGHT').length,
    eligible: facts.filter(row => row.outcome !== 'NOT_TAUGHT').length,
    skipped: facts.filter(row => row.outcome === 'SKIPPED').length,
    interrupted: facts.filter(row => row.outcome === 'INTERRUPTED').length,
    quality: overall.accuracy === null ? 'unavailable' : overall.valid < overall.planned ? 'limited' : 'complete',
    facets: Array.from(new Set(facts.map(row => row.facet))).map(facet => ({
      facet, ...summarize(facts.filter(row => row.facet === facet), 4),
    })),
    facts,
  }
}
