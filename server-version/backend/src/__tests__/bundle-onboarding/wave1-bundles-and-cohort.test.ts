import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkBundleGitRelease } from '../../modules/bundle-product/git-release'
import { loadPackage } from '../../modules/assessment-bundle/onboarding/loader'
import { dependencyBlockers } from '../../modules/assessment-bundle/onboarding/dependencies'
import { verifyPackageFixtures } from '../../modules/assessment-bundle/onboarding/fixtures'
import { summarizeBundleThemeCohort } from '../../modules/assessment-bundle/cohort-theme-summary'

const PACKAGES_ROOT = path.resolve(__dirname, '../../modules/assessment-bundle/packages')

describe('Wave-1 flagship popular-science DECL_v3 bundles', () => {
  it('validates learning_motivation_math_support@0.2.0 with Wave-1 1.1.0 scales and three entries', () => {
    const pack = loadPackage(path.join(PACKAGES_ROOT, 'learning_motivation_math_support', '0.2.0'))
    expect(pack.schemaVersion).toBe(3)
    expect(dependencyBlockers(pack)).toEqual([])
    expect(verifyPackageFixtures(pack)).toHaveLength(4)
    expect(pack.manifest.definition.slots.filter(s => s.unitType === 'SCALE').map(s => `${s.instrumentKey}@${s.instrumentVersion}`)).toEqual([
      'academic_self_concept_mathematics_zh_cn@1.1.0',
      'academic_self_efficacy_mathematics_zh_cn@1.1.0',
      'value_cost_mathematics_zh_cn@1.1.0',
    ])

    const release = checkBundleGitRelease(PACKAGES_ROOT, 'learning_motivation_math_support')
    const v020 = release.versions.find(v => v.releaseKey === '0.2.0')
    expect(v020).toMatchObject({
      state: 'ONLINE',
      effectiveState: 'ONLINE',
      allowedEntries: ['TRAINING', 'SCHOOL', 'SURVEY'],
    })
  })

  it('validates learning_habits_resilience_zh_cn@1.0.0 within the shared youth population and WHO-5 license', () => {
    const pack = loadPackage(path.join(PACKAGES_ROOT, 'learning_habits_resilience_zh_cn', '1.0.0'))
    expect(pack.schemaVersion).toBe(3)
    expect(pack.manifest.definition.publicationRequirements.nonCommercialOnly).toBe(true)
    expect(pack.manifest.definition.population).toMatchObject({ subjectPopulation: 'youth', subjectMinAgeYears: 12, subjectMaxAgeYears: 18 })
    expect(pack.manifest.definition.limitations.join(' ')).toContain('CC BY-NC-SA 3.0 IGO')
    expect(dependencyBlockers(pack)).toEqual([])
    expect(verifyPackageFixtures(pack)).toHaveLength(4)

    const release = checkBundleGitRelease(PACKAGES_ROOT, 'learning_habits_resilience_zh_cn')
    expect(release.versions[0]).toMatchObject({
      releaseKey: '1.0.0',
      state: 'ONLINE',
      effectiveState: 'ONLINE',
      allowedEntries: ['TRAINING', 'SCHOOL', 'SURVEY'],
    })
  })

  it('validates selfie4t_2022tk_full_profile_zh_cn@1.0.0 with zero domain/total scores and EU CC BY 4.0 compliance', () => {
    const pack = loadPackage(path.join(PACKAGES_ROOT, 'selfie4t_2022tk_full_profile_zh_cn', '1.0.0'))
    expect(pack.schemaVersion).toBe(3)
    expect(pack.rules.derivations).toEqual([])
    expect(pack.rules.theme).toBeUndefined()
    expect(pack.report.rows).toHaveLength(32)
    expect(pack.manifest.definition.limitations.join(' ')).toContain('CC BY 4.0')
    expect(pack.manifest.definition.limitations.join(' ')).toContain('无领域均分及总体分数')
    expect(dependencyBlockers(pack)).toEqual([])
    expect(verifyPackageFixtures(pack)).toHaveLength(4)

    const release = checkBundleGitRelease(PACKAGES_ROOT, 'selfie4t_2022tk_full_profile_zh_cn')
    expect(release.versions[0]).toMatchObject({
      releaseKey: '1.0.0',
      state: 'ONLINE',
      effectiveState: 'ONLINE',
      allowedEntries: ['SCHOOL', 'TEACHER', 'SURVEY'],
    })
  })
})

describe('Bundle theme cohort summary (School teacher privacy boundary)', () => {
  it('suppresses the entire distribution when eligible respondents are below minimumN', () => {
    const summary = summarizeBundleThemeCohort([
      { state: 'MATCHED', profileId: 'steady_driver' },
      { state: 'MATCHED', profileId: 'steady_driver' },
      { state: 'WITHHELD', profileId: null },
    ])
    expect(summary.status).toBe('SUPPRESSED_SMALL_COHORT')
    expect(summary.respondentCount).toBeNull()
    expect(summary.buckets).toEqual([])
  })

  it('aggregates theme proportions and suppresses small cells (< minimumN) without exposing individual outliers', () => {
    const summary = summarizeBundleThemeCohort([
      { state: 'MATCHED', profileId: 'steady_driver' },
      { state: 'MATCHED', profileId: 'steady_driver' },
      { state: 'MATCHED', profileId: 'steady_driver' },
      { state: 'MATCHED', profileId: 'steady_driver' },
      { state: 'MATCHED', profileId: 'high_cost_warning' },
      { state: 'MATCHED', profileId: 'high_cost_warning' },
      { state: 'MATCHED', profileId: 'high_cost_warning' },
      { state: 'MATCHED', profileId: 'stuck_overload' }, // small cell (1) -> suppressed
      { state: 'BOUNDARY', profileId: null },            // small cell (1) -> suppressed
      { state: 'BOUNDARY', profileId: null },            // together 1 + 2 = 3 suppressed (>= minN)
    ], {
      labelsByProfileId: {
        steady_driver: '稳健自驱型',
        high_cost_warning: '高耗能硬撑型',
      },
    })
    expect(summary.status).toBe('READY')
    expect(summary.respondentCount).toBe(10)
    expect(summary.suppressedSmallCellCount).toBe(3)
    expect(summary.buckets).toEqual([
      { key: 'steady_driver', label: '稳健自驱型', count: 4, proportion: 0.4 },
      { key: 'high_cost_warning', label: '高耗能硬撑型', count: 3, proportion: 0.3 },
    ])
  })

  it('prevents residual single-cell deduction by rolling up the next smallest bucket when suppressed count < minimumN', () => {
    const summary = summarizeBundleThemeCohort([
      { state: 'MATCHED', profileId: 'steady_driver' },
      { state: 'MATCHED', profileId: 'steady_driver' },
      { state: 'MATCHED', profileId: 'steady_driver' },
      { state: 'MATCHED', profileId: 'steady_driver' },
      { state: 'MATCHED', profileId: 'high_cost_warning' },
      { state: 'MATCHED', profileId: 'high_cost_warning' },
      { state: 'MATCHED', profileId: 'high_cost_warning' },
      { state: 'MATCHED', profileId: 'stuck_overload' }, // 1 student alone -> triggers complementary suppression
    ])
    expect(summary.status).toBe('READY')
    expect(summary.respondentCount).toBe(8)
    expect(summary.buckets).toEqual([
      { key: 'steady_driver', label: 'steady_driver', count: 4, proportion: 0.5 },
    ])
    expect(summary.suppressedSmallCellCount).toBe(4)
  })
})
