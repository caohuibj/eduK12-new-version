import { describe, expect, it } from 'vitest'
import { listCognitiveRegistryEntries } from '../../modules/cognitive/cognitive.registry'
import { cognitiveSeeds } from '../../modules/cognitive/generated/seeds'
import { mergeProfileConfig } from '../../modules/cognitive/profile-freeze'
import { cognitiveCatalog } from '../../modules/cognitive/generated/catalog'
import { listNativeTaxonomyConfigOverrides, nativeTaxonomyMappings, resolveNativeTaxonomy } from '../../modules/cognitive/library/native-taxonomy'
import { buildCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { catalogConfigTaxonomyIssues, catalogTaxonomyIssues } from '../../modules/cognitive/onboarding/taxonomy'

describe('native task catalog classification', () => {
  it('accounts for every product task and each reviewed engine/scoring pair in both directions', () => {
    const entries = listCognitiveRegistryEntries().filter(entry => entry.testType !== 'fake')
    const reviewed = Object.values(cognitiveCatalog).flatMap(task =>
      Object.keys(task.taxonomy?.reviewedVersions ?? {}).map(pair => task.testType + '/' + pair),
    )
    const actual = entries.map(entry => [entry.testType, entry.engineVersion, entry.scoringVersion].join('/'))
    expect(Object.keys(nativeTaxonomyMappings).sort()).toEqual(Object.keys(cognitiveCatalog).sort())
    expect(reviewed.sort()).toEqual(actual.sort())
    for (const entry of entries) {
      const mapping = resolveNativeTaxonomy(entry.testType, entry.engineVersion, entry.scoringVersion)
      const identity = [entry.testType, entry.engineVersion, entry.scoringVersion].join('/')
      expect(catalogTaxonomyIssues(mapping, entry.metricDefinitions), identity).toEqual([])
    }
  })

  it('applies a config override only to its registered seed, engine/scorer and frozen profile', () => {
    const entries = listCognitiveRegistryEntries()
    for (const item of listNativeTaxonomyConfigOverrides()) {
      const entry = entries.find(entry => entry.testType === item.testType && entry.engineVersion === item.engineVersion
        && entry.scoringVersion === item.scoringVersion)!
      expect(catalogConfigTaxonomyIssues(item, buildCognitiveV2TaskDefinition(entry), cognitiveSeeds)).toEqual([])
    }

    const type = 'trailmaking'
    const engine = '1.0.0'
    const scoring = '1.0.0'
    const generic = resolveNativeTaxonomy(type, engine, scoring)
    expect(generic?.primary).toBe('03.03')
    expect(generic?.secondary).toEqual([])
    const entry = entries.find(item => item.testType === type)!
    for (const configVersion of ['1.0.0', '1.0.0-report3']) {
      const seed = cognitiveSeeds.find(item => item.testType === type && item.configVersion === configVersion)!
      for (const profile of ['experience', 'standard', 'research'] as const) {
        const protocol = mergeProfileConfig(entry, seed.config, profile) as { form: string }
        const mapping = resolveNativeTaxonomy(type, engine, scoring, configVersion, profile)
        expect(mapping?.primary).toBe('03.03')
        expect(mapping?.secondary.includes('07.04')).toBe(protocol.form === 'AB')
        expect(mapping?.metrics.includes('setShiftCostMs')).toBe(protocol.form === 'AB')
      }
      expect(resolveNativeTaxonomy(type, engine, scoring, configVersion)).toBe(generic)
    }
    expect(resolveNativeTaxonomy(type, engine, scoring, 'custom', 'standard')).toBe(generic)
    expect(resolveNativeTaxonomy(type, engine, 'new', '1.0.0', 'standard')).toBeUndefined()
  })

  it('rejects an override for the wrong seed, an absent profile, or an unavailable profile metric', () => {
    const override = listNativeTaxonomyConfigOverrides().find(item => item.testType === 'trailmaking' && item.profile === 'standard')!
    const entry = listCognitiveRegistryEntries().find(entry => entry.testType === override.testType
      && entry.engineVersion === override.engineVersion && entry.scoringVersion === override.scoringVersion)!
    const definition = buildCognitiveV2TaskDefinition(entry)
    const otherSeeds = cognitiveSeeds.filter(seed => seed.testType !== entry.testType)
    expect(catalogConfigTaxonomyIssues(override, definition, otherSeeds)).toEqual([
      expect.objectContaining({ message: expect.stringContaining('no registered seed') }),
    ])
    expect(catalogConfigTaxonomyIssues(override, { ...definition, profiles: {} }, cognitiveSeeds)).toEqual([
      expect.objectContaining({ message: expect.stringContaining('Profile is unavailable') }),
    ])
    expect(catalogConfigTaxonomyIssues({ ...override, profile: 'experience' }, definition, cognitiveSeeds)).toEqual([
      expect.objectContaining({ message: expect.stringContaining('Metric unavailable in profile experience: setShiftCostMs') }),
    ])
  })

  it('keeps historical tasks discoverable by their actual construct and scoring semantics', () => {
    expect(resolveNativeTaxonomy('embeddedfigures', '1.0.0', '1.0.0')?.primary).toBe('01.01')
    expect(resolveNativeTaxonomy('embeddedfigures', '1.1.0', '1.1.0')?.primary).toBe('02.02')
    expect(resolveNativeTaxonomy('memory', '1.0.0', '1.0.0')?.metrics).toContain('levelsPassed')
    expect(resolveNativeTaxonomy('memory', '1.0.0', '1.1.0')?.metrics).toContain('totalCorrectTrials')
    expect(resolveNativeTaxonomy('memory', '2.0.0', '1.0.0')).toBeUndefined()
    expect(resolveNativeTaxonomy('fake', '1.0.0', '1.0.0')).toBeUndefined()
    expect(resolveNativeTaxonomy('trustgame')?.label).toBe('分配公平性回应')
  })
})
