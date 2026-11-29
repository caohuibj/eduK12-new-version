import type { CognitiveProfile } from '../cognitive.types'
import type { CognitiveSeed } from '../task-seed.types'
import type { TaskDefinition } from '../v2/types'
import type { NativeTaxonomyMapping } from '../library/native-taxonomy'
import { getCognitiveConstruct } from '../library/taxonomy'

/** Called offline for each declared product identity with its own scoring metric keys. */
export function catalogTaxonomyIssues(
  mapping: NativeTaxonomyMapping | null | undefined,
  metrics: Record<string, { availableProfiles?: readonly CognitiveProfile[] }>,
  profile?: CognitiveProfile,
): { field: string; message: string }[] {
  if (!mapping) return [{ field: 'taxonomy', message: 'Register a catalog classification for this task version.' }]

  const issues: { field: string; message: string }[] = []
  if (!getCognitiveConstruct(mapping.primary))
    issues.push({ field: 'taxonomy.primary', message: `Unknown primary construct: ${mapping.primary}` })
  const used = new Set([mapping.primary])
  for (const key of mapping.secondary) {
    if (!getCognitiveConstruct(key) || used.has(key))
      issues.push({ field: 'taxonomy.secondary', message: `Unknown or repeated secondary construct: ${key}` })
    used.add(key)
  }
  if (!mapping.label.trim() || !mapping.rationale.trim())
    issues.push({ field: 'taxonomy', message: 'Supply the tool name and explain the link between task, metric and primary construct.' })
  if (mapping.metrics.length === 0)
    issues.push({ field: 'taxonomy.metrics', message: 'Reference at least one metric from this scoring identity.' })
  for (const key of mapping.metrics) {
    if (!Object.prototype.hasOwnProperty.call(metrics, key))
      issues.push({ field: 'taxonomy.metrics', message: `Metric absent from this scoring identity: ${key}` })
    else if (profile && !metrics[key].availableProfiles?.includes(profile))
      issues.push({ field: 'taxonomy.metrics', message: `Metric unavailable in profile ${profile}: ${key}` })
  }
  return issues
}

/** Validate a config-specific declaration against the same seed identity and profile used at intake. */
export function catalogConfigTaxonomyIssues(
  override: { configVersion: string; profile: CognitiveProfile; mapping: NativeTaxonomyMapping },
  definition: Pick<TaskDefinition, 'testType' | 'engineVersion' | 'scoringVersion' | 'metrics' | 'profiles'>,
  seeds: readonly CognitiveSeed[],
) {
  const { configVersion, profile, mapping } = override
  const issues = catalogTaxonomyIssues(mapping, definition.metrics, profile)
  const knownSeed = seeds.some(seed => seed.configVersion === configVersion && seed.testType === definition.testType
    && seed.engineVersion === definition.engineVersion && seed.scoringVersion === definition.scoringVersion)
  if (!knownSeed) issues.push({ field: 'configVersions', message: 'Config has no registered seed for this scoring identity.' })
  if (!definition.profiles[profile]) issues.push({ field: 'profiles', message: 'Profile is unavailable for this scoring identity.' })
  return issues.map(issue => ({
    field: `taxonomy.reviewedVersions.${definition.engineVersion}/${definition.scoringVersion}.configOverrides`,
    message: `${configVersion}/${profile} (${issue.field}): ${issue.message}`,
  }))
}
