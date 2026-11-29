import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createCodeBundleDefinitionProvider } from '../../modules/bundle-product/code-catalog'
import { nonNativeTaxonomyMappings } from '../../modules/cognitive/library/non-native-taxonomy'
import { cognitiveSuitePurposes, getCognitiveConstruct, getCognitiveDomain } from '../../modules/cognitive/library/taxonomy'

const bundles = createCodeBundleDefinitionProvider().list().map(entry => entry.definition)

describe('non-native cognitive measurement catalog', () => {
  it('ties every mapping to a unique reviewed source version and actual reported measures', async () => {
    const identities = new Set<string>()
    for (const row of nonNativeTaxonomyMappings) {
      const identity = [row.family, row.toolKey, row.version].join('/')
      expect(identities.has(identity), identity).toBe(false)
      identities.add(identity)
      for (const key of [row.primary, ...row.secondary]) {
        if (!key) continue
        expect(getCognitiveConstruct(key), identity).toBeDefined()
        expect(row.covered, identity).toContain(key.split('.')[0])
      }
      for (const domain of row.covered) expect(getCognitiveDomain(domain), identity).toBeDefined()
      if (row.purpose) {
        expect(row.family).toBe('BUNDLE')
        expect(cognitiveSuitePurposes.map(purpose => purpose.key)).toContain(row.purpose)
      }
      let scores: string[]
      if (row.family === 'BUNDLE') {
        const definition = bundles.find(bundle => bundle.bundleKey === row.toolKey && bundle.bundleVersion === row.version)
        if (!definition) throw new Error('Missing source for ' + identity)
        scores = definition.slots.flatMap(slot => slot.valueSelectors ?? [])
      } else {
        const modulePath = resolve('src/modules/scale/instruments', row.toolKey, row.version, 'instrument.ts')
        const { SCALE_INSTRUMENT_SOURCE: source } = await import(modulePath)
        expect(source.identity).toEqual({ instrumentKey: row.toolKey, instrumentVersion: row.version })
        scores = source.executable.definition.report.primaryScoreKeys
      }
      for (const metric of row.metrics) expect(scores, identity).toContain(metric)
    }
  })

  it('accounts for declared cognitive bundles and distinguishes version-specific coverage', () => {
    const mapped = nonNativeTaxonomyMappings.filter(row => row.family === 'BUNDLE')
    for (const definition of bundles) {
      if (definition.category === 'cognitive') {
        expect(mapped.find(row => row.toolKey === definition.bundleKey && row.version === definition.bundleVersion)).toBeDefined()
      }
    }
    const adult = mapped.filter(row => row.toolKey === 'integrated_gonogo_adexi_adult_zh_cn_v1')
    expect(adult.find(row => row.version === '1.0.0')?.covered).not.toContain('03')
    expect(adult.find(row => row.version === '1.1.0')?.covered).toContain('03')
    const singleDomain = mapped.find(row => row.toolKey === 'child_cognitive_tasks_zh_cn')
    expect(singleDomain?.covered).toEqual(['07'])
    expect(singleDomain?.purpose).toBeUndefined()
    expect(mapped.some(row => row.toolKey === 'learning_motivation_math_support')).toBe(false)
  })
})
