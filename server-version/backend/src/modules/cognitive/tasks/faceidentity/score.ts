import { blockScorer } from '../../block-activities/scoring'
import { activity, material, type Match } from './protocol'
export function summarize(blocks: Match[][]) {
  const rows = blocks.flat(),
    same = rows.filter((r) => r.same && r.response !== 'skip'),
    diff = rows.filter((r) => !r.same && r.response !== 'skip')
  const hits = same.filter((r) => r.response === 'same').length,
    falseMatches = diff.filter((r) => r.response === 'same').length
  return {
    sameHitRate: same.length ? hits / same.length : null,
    falseMatchRate: diff.length ? falseMatches / diff.length : null,
    sameHits: hits,
    falseMatches,
    sameAnswered: same.length,
    differentAnswered: diff.length,
    offered: rows.length,
    skipped: rows.filter((r) => r.response === 'skip').length,
  }
}
export const score = blockScorer(material, activity, summarize)
