import { canonicalHash } from '../assessment-runtime/canonical'
import { MathSupportEpisodeError } from './episode.service'

export const mathSupportClassMinimum = 10
const minimumCategory = 5

export type ClassMetricInput = {
  id: string
  label: string
  unit: string
  rows: readonly { studentId: string; sourceResultHash: string; value: number }[]
}
type ContributorManifest = Record<string, string[]>

function safeCohortRange(n: number) {
  const lower = Math.floor(n / 5) * 5
  return [lower, lower + 4] as const
}

function changedFew(current: readonly string[], previous: readonly string[]) {
  const old = new Set(previous)
  const shared = current.reduce((count, value) => count + Number(old.has(value)), 0)
  return [current.length - shared, previous.length - shared].some(difference =>
    difference > 0 && difference < mathSupportClassMinimum)
}

export function projectMathSupportClassMetrics(inputs: readonly ClassMetricInput[], previous: readonly ContributorManifest[]) {
  if (new Set(inputs.map(input => input.id)).size !== inputs.length)
    throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_CLASS_REPORT_INTEGRITY')
  const contributors: ContributorManifest = {}
  const metrics = inputs.map(input => {
    const { id, label, unit, rows } = input
    if (!id || new Set(rows.map(row => row.studentId)).size !== rows.length
      || rows.some(row => !row.studentId || !row.sourceResultHash || !Number.isFinite(row.value))) {
      throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_CLASS_REPORT_INTEGRITY')
    }
    const suppressed = { id, label, state: 'SUPPRESSED' as const }
    if (rows.length < mathSupportClassMinimum) return suppressed
    const members = rows.map(({ studentId, sourceResultHash }) => canonicalHash({ studentId, sourceResultHash })).sort()
    if (previous.some(release => release[id] && changedFew(members, release[id]))) return suppressed
    contributors[id] = members
    return {
      id, label, unit, state: 'READY' as const,
      mean: rows.reduce((sum, row) => sum + row.value, 0) / rows.length,
      validNRange: safeCohortRange(rows.length),
    }
  })
  return { metrics, contributors }
}

export function projectMathSupportClassCounts(cells: readonly { key: string; count: number }[]) {
  if (new Set(cells.map(cell => cell.key)).size !== cells.length
    || cells.some(cell => !Number.isSafeInteger(cell.count) || cell.count < 0)) {
    throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_CLASS_REPORT_INTEGRITY')
  }
  if (cells.reduce((n, cell) => n + cell.count, 0) < mathSupportClassMinimum) return { state: 'SUPPRESSED' as const }
  const hidden = new Set(cells.filter(cell => cell.count < minimumCategory).map(cell => cell.key))
  if (hidden.size === 1) {
    const complement = cells.filter(cell => !hidden.has(cell.key))
      .sort((a, b) => a.count - b.count || a.key.localeCompare(b.key))[0]
    if (complement) hidden.add(complement.key)
  }
  if (hidden.size === cells.length) return { state: 'SUPPRESSED' as const }
  return { state: 'READY' as const, cells: cells.map(cell => ({ key: cell.key, count: hidden.has(cell.key) ? null : cell.count })) }
}
