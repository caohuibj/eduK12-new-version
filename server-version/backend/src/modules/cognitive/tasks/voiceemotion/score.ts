import { blockScorer } from '../../block-activities/scoring'
import { activity, material, moods, type Judgment } from './protocol'
export function summarize(blocks: Judgment[][]) {
  const rows = blocks.flat(),
    out: Record<string, number | null> = {
      offered: rows.length,
      unheard: rows.filter((r) => !r.heard).length,
      skipped: rows.filter((r) => r.response === 'skip').length,
    }
  for (const mood of moods) {
    const valid = rows.filter((r) => r.target === mood && r.heard && r.response !== 'skip')
    const correct = valid.filter((r) => r.response === mood).length
    out[mood + 'Count'] = valid.length
    out[mood + 'Correct'] = correct
    out[mood + 'Rate'] = valid.length ? correct / valid.length : null
  }
  return out
}
export const score = blockScorer(material, activity, summarize)
