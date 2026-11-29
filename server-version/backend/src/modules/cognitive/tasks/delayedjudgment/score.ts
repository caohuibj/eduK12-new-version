import { rankArea } from '../../block-activities/protocol'
import type { Recall } from './protocol'
export function summarize(blocks: Recall[][]) {
  const rows = blocks.flat(),
    success = rows.filter((x) => x.right).map((x) => x.level),
    fail = rows.filter((x) => !x.right).map((x) => x.level)
  return {
    items: rows.length,
    recalled: success.length,
    notRecalled: fail.length,
    blankCount: rows.filter((x) => x.blank).length,
    recallRate: rows.length ? success.length / rows.length : null,
    predictionAuc: rankArea(success, fail),
  }
}
import { blockScorer } from '../../block-activities/scoring'
import { activity, material } from './protocol'
export const score = blockScorer(material, activity, summarize)
