import { cost, type Purchase } from './protocol'
export function summarize(blocks: Purchase[][]) {
  let comparisons = 0,
    violations = 0,
    comparables = 0,
    repeated = 0,
    same = 0,
    purchases = 0,
    unspent = 0
  for (const rows of blocks) {
    purchases += rows.length
    unspent += rows.filter((r) => cost(r.prices, r.selected) < r.budget).length
    // Revealed preference uses actual expenditure, including when the budget was not exhausted.
    const reach = rows.map((a) => rows.map((b) => cost(a.prices, a.selected) >= cost(a.prices, b.selected)))
    for (let k = 0; k < rows.length; k++)
      for (let i = 0; i < rows.length; i++)
        for (let j = 0; j < rows.length; j++) if (reach[i][k] && reach[k][j]) reach[i][j] = true
    for (let i = 0; i < rows.length; i++)
      for (let j = 0; j < rows.length; j++) {
        if (i === j) continue
        comparisons++
        if (reach[i][j]) {
          comparables++
          const b = rows[j]
          if (cost(b.prices, b.selected) > cost(b.prices, rows[i].selected)) violations++
        }
        if (i < j && rows[i].condition === rows[j].condition) {
          repeated++
          if (rows[i].selected.join() === rows[j].selected.join()) same++
        }
      }
  }
  return {
    purchases,
    unspent,
    comparisons,
    reachablePairs: comparables,
    garpViolations: violations,
    repeatedBudgets: repeated,
    sameChoice: same,
    repeatConsistency: repeated ? same / repeated : null,
  }
}
import { blockScorer } from '../../block-activities/scoring'
import { activity, material } from './protocol'
export const score = blockScorer(material, activity, summarize)
