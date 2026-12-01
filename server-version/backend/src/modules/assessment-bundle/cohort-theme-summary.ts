import type { DerivedTheme } from './onboarding/derivations'

export type BundleCohortThemeInput = {
  state: DerivedTheme['state'] | 'WITHHELD'
  profileId: string | null
}

export type BundleCohortBucket = {
  key: string
  label: string
  count: number
  proportion: number
}

export type BundleThemeCohortSummary = {
  schemaVersion: 'bundle-theme-cohort-v1'
  status: 'READY' | 'SUPPRESSED_SMALL_COHORT'
  minimumN: number
  respondentCount: number
  suppressedSmallCellCount: number
  buckets: BundleCohortBucket[]
  privacyNotice: string
}

const DEFAULT_MIN_COHORT_N = 3
const NON_MATCHED_KEY = '__other_non_matched__'
const PRIVACY_NOTICE = '仅展示匿名群体画像分布；单格人数低于最小保护阈值时自动合并隐藏，绝不回溯或披露学生个体报告。'

/**
 * Pure, identity-free cohort distribution aggregator for School/Teacher group views.
 * Enforces minimum cohort size (>= 3) AND small-cell suppression so individual
 * students cannot be inferred from rare profile buckets.
 */
export function summarizeBundleThemeCohort(
  records: readonly BundleCohortThemeInput[],
  options?: {
    minimumN?: number
    labelsByProfileId?: Readonly<Record<string, string>>
  },
): BundleThemeCohortSummary {
  const minimumN = Math.max(DEFAULT_MIN_COHORT_N, Math.floor(options?.minimumN ?? DEFAULT_MIN_COHORT_N))
  const eligible = records.filter(item => item.state !== 'WITHHELD')
  const respondentCount = eligible.length

  if (respondentCount < minimumN) {
    return {
      schemaVersion: 'bundle-theme-cohort-v1',
      status: 'SUPPRESSED_SMALL_COHORT',
      minimumN,
      respondentCount,
      suppressedSmallCellCount: 0,
      buckets: [],
      privacyNotice: PRIVACY_NOTICE,
    }
  }

  const counts = new Map<string, number>()
  for (const item of eligible) {
    const key = item.state === 'MATCHED' && item.profileId ? item.profileId : NON_MATCHED_KEY
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  const labels = options?.labelsByProfileId ?? {}
  const buckets: BundleCohortBucket[] = []
  let suppressedSmallCellCount = 0

  for (const [key, count] of [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    if (count < minimumN) {
      suppressedSmallCellCount += count
      continue
    }
    buckets.push({
      key,
      label: key === NON_MATCHED_KEY ? '过渡区间或未单独分型' : (labels[key] ?? key),
      count,
      proportion: Math.round((count / respondentCount) * 1000) / 1000,
    })
  }

  // Prevent residual single-cell deduction: if only one bucket was suppressed
  // and its count is < minimumN, do not expose the exact suppressed count when
  // total minus visible buckets would pinpoint a single individual; keep the
  // minimumN floor strictly above 2.
  if (suppressedSmallCellCount > 0 && suppressedSmallCellCount < minimumN && buckets.length > 0) {
    const smallest = buckets.pop()!
    suppressedSmallCellCount += smallest.count
  }

  return {
    schemaVersion: 'bundle-theme-cohort-v1',
    status: 'READY',
    minimumN,
    respondentCount,
    suppressedSmallCellCount,
    buckets,
    privacyNotice: PRIVACY_NOTICE,
  }
}
