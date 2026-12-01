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
  respondentCount: number | null
  suppressedSmallCellCount: number
  buckets: BundleCohortBucket[]
  privacyNotice: string
}

const DEFAULT_MIN_COHORT_N = 3
const THEME_STATE_LABELS = {
  __mixed__: '同时符合多个主题',
  __boundary__: '未匹配单一主题',
  __insufficient__: '本次作答证据不足',
}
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
  const requestedMinimum = options?.minimumN ?? DEFAULT_MIN_COHORT_N
  if (!Number.isSafeInteger(requestedMinimum)) throw new Error('minimumN must be a safe integer')
  const minimumN = Math.max(DEFAULT_MIN_COHORT_N, requestedMinimum)
  const eligible = records.filter(item => !['WITHHELD', 'INVALID', 'NOT_APPLICABLE'].includes(item.state))
  const respondentCount = eligible.length

  if (respondentCount < minimumN) {
    return {
      schemaVersion: 'bundle-theme-cohort-v1',
      status: 'SUPPRESSED_SMALL_COHORT',
      minimumN,
      respondentCount: null,
      suppressedSmallCellCount: 0,
      buckets: [],
      privacyNotice: PRIVACY_NOTICE,
    }
  }

  const counts = new Map<string, number>()
  for (const item of eligible) {
    const key = item.state === 'MATCHED' && item.profileId ? item.profileId
      : item.state === 'MIXED' ? '__mixed__' : item.state === 'INSUFFICIENT' ? '__insufficient__' : '__boundary__'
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
      label: THEME_STATE_LABELS[key as keyof typeof THEME_STATE_LABELS] ?? (Object.hasOwn(labels, key) ? labels[key] : key),
      count,
      proportion: Math.round((count / respondentCount) * 1000) / 1000,
    })
  }

  // Keep the hidden remainder large enough even when totals are visible.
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
