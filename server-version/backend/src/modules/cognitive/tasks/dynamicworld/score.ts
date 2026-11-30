import type { WorldResult } from './protocol'
export function summarize(rows: WorldResult[]) {
  const sum = (key: Exclude<keyof WorldResult, 'success'>) => rows.reduce((n, x) => n + x[key], 0)
  return {
    systems: rows.length,
    identified: sum('identified'),
    relationships: sum('links'),
    relationAccuracy: rows.length ? sum('identified') / sum('links') : null,
    reachedGoals: rows.filter((x) => x.success).length,
    goalRate: rows.length ? rows.filter((x) => x.success).length / rows.length : null,
    meanDistance: rows.length ? sum('distance') / rows.length : null,
    controlActions: sum('actions'),
    explorationVariety: sum('explored'),
  }
}
import { blockScorer } from '../../block-activities/scoring'
import { activity, material } from './protocol'
export const score = blockScorer(material, activity, summarize)
