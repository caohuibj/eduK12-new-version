import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkBundleGitRelease } from '../../modules/bundle-product/git-release'
import { loadPackage } from '../../modules/assessment-bundle/onboarding/loader'
import { dependencyBlockers } from '../../modules/assessment-bundle/onboarding/dependencies'
import { verifyPackageFixtures } from '../../modules/assessment-bundle/onboarding/fixtures'
import { packageEntry } from '../../modules/assessment-bundle/onboarding/catalog'
import { summarizeBundleThemeCohort } from '../../modules/assessment-bundle/cohort-theme-summary'
import { freezeBundleProductionDefinition } from '../../modules/bundle-product/definition-provider'
import { prepareSurveyNativeAdmissions } from '../../modules/bundle-product/survey-native-admission'
import type { FrozenGovernedPackage } from '../../modules/survey/publication.service'

const PACKAGES_ROOT = path.resolve(__dirname, '../../modules/assessment-bundle/packages')
const frozenAt = new Date('2026-12-01T00:00:00.000Z')

function prepareAgeBoundStart(bundleKey: string, background: Record<string, unknown>) {
  const pack = loadPackage(path.join(PACKAGES_ROOT, bundleKey, '1.0.0'))
  const definition = freezeBundleProductionDefinition(packageEntry(pack), { frozenAt: frozenAt.toISOString(), sourceReference: 'test' })
  const slots = pack.manifest.definition.slots.map(slot => ({ slotKey: slot.slotKey, kind: slot.unitType,
    instrumentKey: slot.unitType === 'FORM' ? 'background' : slot.instrumentKey }))
  const context = definition.contextDefinition!.fields.map(field => ({ contextKey: field.contextKey,
    slotKey: 'context', itemKey: field.contextKey }))
  const source = { importId: 'test-import', slots, nativeBundle: { definition,
    source: { definitionHash: definition.contentHash, context } } } as FrozenGovernedPackage
  return prepareSurveyNativeAdmissions([source], {background}, frozenAt, slots[1].instrumentKey)
}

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

  it('checks the frozen birth month and required grade or teacher role before starting age-bounded tools', () => {
    const habits = 'learning_habits_resilience_zh_cn', selfie = 'selfie4t_2022tk_full_profile_zh_cn'
    expect(prepareAgeBoundStart(habits, { birth_year_month: '2012-10', grade_level: 8 })[0].demographic?.values.ageMonthsAtFreeze).toBe(170)
    expect(() => prepareAgeBoundStart(habits, { birth_year_month: '2006-10', grade_level: 8 })).toThrow('SURVEY_NATIVE_AGE_OUTSIDE_POPULATION')
    expect(() => prepareAgeBoundStart(habits, { birth_year_month: '2012-10', grade_level: 5 })).toThrow('SURVEY_NATIVE_ADMISSION_REQUIRED')
    expect(prepareAgeBoundStart(selfie, { birth_year_month: '1998-08', teaches_k12: true, teaching_stage: '初中' })).toHaveLength(1)
    expect(() => prepareAgeBoundStart(selfie, { birth_year_month: '2012-10', teaches_k12: true, teaching_stage: '初中' })).toThrow('SURVEY_NATIVE_AGE_OUTSIDE_POPULATION')
    expect(() => prepareAgeBoundStart(selfie, { birth_year_month: '1998-08', teaches_k12: false, teaching_stage: '初中' })).toThrow('SURVEY_NATIVE_ADMISSION_REQUIRED')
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
