import type { Offer } from './protocol'
export function summarize(blocks: Offer[][]) {
  const rows = blocks.flat(),
    hard = rows.filter((x) => x.high),
    out: Record<string, number | null> = {
      offers: rows.length,
      switchChoices: hard.length,
      completedOffers: rows.filter((r) => r.skips === 0).length,
      earnedOffers: rows.filter((r) => r.hits >= 3).length,
      skippedItems: rows.reduce((n, x) => n + x.skips, 0),
      earnedPoints: rows.reduce((n, x) => n + (x.hits >= 3 ? (x.high ? x.reward : 2) : 0), 0),
    }
  for (const reward of [2, 4, 6]) {
    const set = rows.filter((x) => x.reward === reward)
    out['offers' + reward] = set.length
    out['choiceRate' + reward] = set.length ? set.filter((x) => x.high).length / set.length : null
  }
  return out
}
import { blockScorer } from '../../block-activities/scoring'
import { activity, material } from './protocol'
export const score = blockScorer(material, activity, summarize)
