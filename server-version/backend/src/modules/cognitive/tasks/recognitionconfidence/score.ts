import { rankArea } from '../../block-activities/protocol'
import type { Choice } from './protocol'
export function summarize(blocks: Choice[][]) {
  const rows = blocks.flat(),
    correct = rows.filter((x) => x.correct),
    rated = rows.filter((x) => x.confidence !== null)
  const high = rated.filter((x) => x.correct).map((x) => x.confidence!),
    low = rated.filter((x) => !x.correct).map((x) => x.confidence!)
  return {
    judgments: rows.length,
    hits: rows.filter((x) => x.old && x.yes).length,
    falseAlarms: rows.filter((x) => !x.old && x.yes).length,
    accuracy: rows.length ? correct.length / rows.length : null,
    correctRated: high.length,
    errorRated: low.length,
    missingConfidence: rows.length - rated.length,
    type2Auc: rankArea(high, low),
  }
}
import { blockScorer } from '../../block-activities/scoring'
import { activity, material } from './protocol'
export const score = blockScorer(material, activity, summarize)
