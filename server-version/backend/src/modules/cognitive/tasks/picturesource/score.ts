import type { Recognition } from './protocol'
export function summarize(blocks: Recognition[][]) {
  const rows = blocks.flat(),
    old = rows.filter((x) => x.old),
    fresh = rows.filter((x) => !x.old),
    hits = old.filter((x) => x.yes),
    correctSource = hits.filter((x) => x.sourceCorrect).length
  return {
    oldItems: old.length,
    newItems: fresh.length,
    hits: hits.length,
    falseAlarms: fresh.filter((x) => x.yes).length,
    hitRate: old.length ? hits.length / old.length : null,
    falseAlarmRate: fresh.length ? fresh.filter((x) => x.yes).length / fresh.length : null,
    sourceHits: correctSource,
    sourceOpportunities: hits.length,
    sourceAccuracy: hits.length >= 2 ? correctSource / hits.length : null,
  }
}
import { blockScorer } from '../../block-activities/scoring'
import { activity, material } from './protocol'
export const score = blockScorer(material, activity, summarize)
