import type { Allocation } from './protocol'
export function summarize(blocks: Allocation[][]) {
  const rows = blocks.flat(),
    self = rows.filter((x) => x.self),
    fixed = rows.filter((x) => !x.self)
  const sum = (list: Allocation[], key: Exclude<keyof Allocation, 'self'>) =>
    list.reduce((n, r) => n + r[key], 0)
  const items = sum(self, 'items'),
    picks = sum(self, 'picks'),
    selfGain = items ? (sum(self, 'final') - sum(self, 'initial')) / items : null,
    fixedGain = items ? (sum(fixed, 'final') - sum(fixed, 'initial')) / items : null
  return {
    itemsPerArm: items,
    selfInitial: sum(self, 'initial'),
    fixedInitial: sum(fixed, 'initial'),
    selfFinal: sum(self, 'final'),
    fixedFinal: sum(fixed, 'final'),
    opportunities: sum(self, 'slots'),
    picks,
    repeatedPicks: sum(self, 'repeats'),
    weakPicks: sum(self, 'weakPicks'),
    selfGain,
    fixedGain,
    gainDifference: selfGain !== null && fixedGain !== null && picks > 0 ? selfGain - fixedGain : null,
  }
}
import { blockScorer } from '../../block-activities/scoring'
import { activity, material } from './protocol'
export const score = blockScorer(material, activity, summarize)
