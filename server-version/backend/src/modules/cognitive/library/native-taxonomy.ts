import { cognitiveCatalog } from '../generated/catalog'
import registered from '../generated/identities.json'
import type { CognitiveProfile } from '../cognitive.types'
import type { NativeTaxonomyMapping } from './catalog-contract'

export type { NativeTaxonomyMapping } from './catalog-contract'

interface NativeConfigOverride {
  testType: string
  engineVersion: string
  scoringVersion: string
  configVersion: string
  profile: CognitiveProfile
  mapping: NativeTaxonomyMapping
}

const defaults: Record<string, NativeTaxonomyMapping> = Object.create(null)
const reviewed = new Map<string, NativeTaxonomyMapping>()
const configOverrides = new Map<string, NativeConfigOverride>()
const registeredIdentities = new Set(registered.identities.map(({ testType, engineVersion, scoringVersion }) =>
  [testType, engineVersion, scoringVersion].join('/'),
))

for (const { testType, taxonomy } of Object.values(cognitiveCatalog)) {
  if (!taxonomy) continue
  const { reviewedVersions, ...mapping } = taxonomy
  defaults[testType] = mapping
  for (const [pair, review] of Object.entries(reviewedVersions)) {
    const key = [testType, pair].join('/')
    if (!registeredIdentities.has(key)) continue
    const { configOverrides: configurations = [], ...override } = review ?? {}
    const versionMapping = Object.keys(override).length ? {...mapping, ...override} : mapping
    reviewed.set(key, versionMapping)
    const [engineVersion, scoringVersion] = pair.split('/')
    for (const config of configurations) {
      const configMapping = {...versionMapping, ...config.mapping}
      for (const configVersion of config.configVersions) {
        for (const profile of config.profiles) {
          const configKey = JSON.stringify([key, configVersion, profile])
          if (configOverrides.has(configKey)) throw new Error('Duplicate cognitive taxonomy override: ' + configKey)
          configOverrides.set(configKey, {testType, engineVersion, scoringVersion, configVersion, profile, mapping: configMapping})
        }
      }
    }
  }
}

/** Tool-level labels for browsing. Use the reviewed version for facets and evidence. */
export const nativeTaxonomyMappings: Readonly<Record<string, NativeTaxonomyMapping>> = defaults

export function listNativeTaxonomyConfigOverrides(): NativeConfigOverride[] {
  return [...configOverrides.values()]
}

export function resolveNativeTaxonomy(
  testType: string,
  engineVersion?: string,
  scoringVersion?: string,
  configVersion?: string,
  profile?: string,
): NativeTaxonomyMapping | undefined {
  if (engineVersion === undefined && scoringVersion === undefined && configVersion === undefined && profile === undefined) {
    return defaults[testType]
  }
  if (!engineVersion || !scoringVersion) return undefined
  const key = [testType, engineVersion, scoringVersion].join('/')
  const exact = configVersion && profile ? configOverrides.get(JSON.stringify([key, configVersion, profile])) : undefined
  return exact?.mapping ?? reviewed.get(key)
}
