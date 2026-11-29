import { blockScorer } from '../../block-activities/scoring'
import { material, activity, type Response } from './protocol'
export function summarize(blocks: Response[][]) {
  const out: Record<string, number | null> = {}
  for (const condition of ['speaker', 'rule'] as const) {
    const rows = blocks.flat().filter((r) => r.condition === condition),
      conflicts = rows.filter((r) => r.conflict),
      baseline = rows.filter((r) => !r.conflict)
    const intrusions = conflicts.filter((r) => r.intrusion).length
    out[condition + 'Conflicts'] = conflicts.length
    out[condition + 'Intrusions'] = intrusions
    out[condition + 'IntrusionRate'] = conflicts.length ? intrusions / conflicts.length : null
    out[condition + 'BaselineCorrect'] = baseline.filter((r) => r.correct).length
    out[condition + 'BaselineCount'] = baseline.length
    out[condition + 'ConflictCorrect'] = conflicts.filter((r) => r.correct).length
  }
  return out
}
export const score = blockScorer(material, activity, summarize)
