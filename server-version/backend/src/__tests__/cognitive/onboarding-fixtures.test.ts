import fs from 'node:fs'
import { describe, it, expect, vi } from 'vitest'
import { cognitiveExecutionEntries } from '../../modules/cognitive/generated/execution'
import { validateExecutableFixtures } from '../../modules/cognitive/onboarding/fixtures'
import {
  loadControlledMemorySpeedMaterial, verifyNativeMemorySpeedEvidence,
} from '../../modules/cognitive-ability/memory-speed/native-material'
import {
  createSyntheticCognitiveAbilityFixture, withSyntheticCognitiveAbilityFixture,
} from '../../modules/cognitive/onboarding/synthetic-ability-fixtures'
const load = (e: (typeof cognitiveExecutionEntries)[number]) => {
  const file = `src/modules/cognitive/tasks/${e.testType}/fixtures/${e.engineVersion}-${e.scoringVersion}.json`
  return { file, fixture: JSON.parse(fs.readFileSync(file, 'utf8')) }
}
describe('task-owned executable onboarding evidence', () => {
  it.each(cognitiveExecutionEntries)(
    '$testType/$scoringVersion preserves golden, empty, insufficient and report behavior',
    (e) => {
      const { file, fixture } = load(e)
      const identity = { testType: e.testType, engineVersion: e.engineVersion, scoringVersion: e.scoringVersion }
      const synthetic = createSyntheticCognitiveAbilityFixture(identity)
      const diagnostics = withSyntheticCognitiveAbilityFixture(synthetic, fixture, () => validateExecutableFixtures(e, fixture, file))
      expect(diagnostics.filter((b) => b.severity === 'ERROR')).toEqual([])
      expect(
        diagnostics.filter((b) => b.severity === 'WARNING').map((b) => b.code),
      ).toEqual(
        e.testType === 'bart' && e.scoringVersion === '1.0.0'
          ? ['COG_LEGACY_FRACTIONAL_COUNT', 'COG_LEGACY_FRACTIONAL_COUNT']
          : [],
      )
    },
  )
  it('uses synthetic material only during explicit validation and restores the prior runtime source', () => {
    const entry = cognitiveExecutionEntries.find(candidate => candidate.testType === 'ecab_factrecall')!
    const { file, fixture } = load(entry)
    const synthetic = createSyntheticCognitiveAbilityFixture(fixture.identity)!
    const source = process.env[synthetic.environmentKey]
    try {
      vi.stubEnv(synthetic.environmentKey, undefined)
      expect(validateExecutableFixtures(entry, fixture, file).map(issue => issue.code)).toContain('COG_FIXTURE_EXECUTION_FAILED')
      const folder = withSyntheticCognitiveAbilityFixture(synthetic, fixture, () => {
        const directory = process.env[synthetic.environmentKey]!
        expect(fs.existsSync(directory)).toBe(true)
        expect(validateExecutableFixtures(entry, fixture, file)).toEqual([])
        return directory
      })
      expect(fs.existsSync(folder)).toBe(false)
      expect(process.env[synthetic.environmentKey]).toBeUndefined()
      expect(() => withSyntheticCognitiveAbilityFixture(synthetic, { ...fixture, provenance: 'modified' }, () => []))
        .toThrow('Synthetic onboarding archive does not match')
      expect(process.env[synthetic.environmentKey]).toBeUndefined()
    } finally {
      vi.unstubAllEnvs()
    }
    expect(process.env[synthetic.environmentKey]).toBe(source)
  })
  it('does not produce reviewer authority for a scored memory-speed fixture', () => {
    const entry = cognitiveExecutionEntries.find(candidate => candidate.testType === 'ecab_digitforward')!
    const { fixture } = load(entry)
    const synthetic = createSyntheticCognitiveAbilityFixture(fixture.identity)!
    vi.stubEnv('COGNITIVE_ABILITY_MEMORY_REVIEWER_REGISTRY', undefined)
    try {
      withSyntheticCognitiveAbilityFixture(synthetic, fixture, () => {
        const material = loadControlledMemorySpeedMaterial('T12', synthetic.config)
        expect(material.signedReviews).toEqual([])
        expect(() => verifyNativeMemorySpeedEvidence(material)).toThrow('MATERIAL_UNAVAILABLE')
      })
    } finally {
      vi.unstubAllEnvs()
    }
  })
  it.each([
    [
      'COG_FIXTURE_IDENTITY_MISMATCH',
      (f: any) => (f.identity.scoringVersion = 'unknown'),
    ],
    ['COG_FIXTURE_INVALID', (f: any) => (f.schemaVersion = 2)],
    ['COG_FIXTURE_CASE_MISSING', (f: any) => (f.cases[1].name = 'unrelated')],
    [
      'COG_BOUNDARY_FIXTURE_INVALID',
      (f: any) => (f.cases[1].input.trials = f.cases[0].input.trials),
    ],
    [
      'COG_SCORING_GOLDEN_MISMATCH',
      (f: any) => (f.cases[0].expected.score = -99),
    ],
    [
      'COG_FIXTURE_TRIAL_INVALID',
      (f: any) => (f.cases[0].input.trials[0].payload = { oops: true }),
    ],
    ['COG_FIXTURE_CONFIG_INVALID', (f: any) => (f.cases[0].input.config = {})],
  ])('fails closed with %s', (code, mutate) => {
    const e = cognitiveExecutionEntries[0],
      { file, fixture } = load(e)
    mutate(fixture)
    expect(
      validateExecutableFixtures(e, fixture, file).map((b) => b.code),
    ).toContain(code)
  })
})
