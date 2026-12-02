import type { Prisma } from '@prisma/client'
import { GIT_RELEASE_ACTOR_ID } from '../../utils/gitReleaseIdentity'
import { AdminPermissionError } from '../admin-permissions/service'
import { readGitCognitiveProfileSyncReceipt } from '../assessment-authorization/cognitive-profile-approval'
import { readApprovedCognitiveProfileArtifact } from '../assessment-authorization/cognitive-profile-approved-source'
import { exactStandardCombinationEntryProducts, readToolPolicy, type StandardCombinationEntryProduct } from '../assessment-governance/tool-entry-policy'
import type { DeclarativePackage } from '../assessment-bundle/onboarding/contract'
import { assertAssessmentOperationallyActive } from '../assessment-governance/operational-hold'
import { canonicalHash } from '../assessment-runtime/canonical'
import { getContentRelease } from '../measurement-content/repository'
import { publishedCognitiveConfigMeasurement } from '../measurement-content/cognitive'
import { prepareRelease } from '../measurement-content/release'
import { getScaleInstrumentSource } from '../scale/onboarding/instrument-registry'
import { scaleSourceAxisPayloads } from '../scale/onboarding/source-snapshot'
import { readStaticSjtMeasurementForStart } from '../situational/static-measurement-release'

async function hasGitCognitiveAdmission(tx: Prisma.TransactionClient, configId: string, profile: string, entries?: readonly StandardCombinationEntryProduct[]) {
  const events = { actorId: GIT_RELEASE_ACTOR_ID, resourceId: configId }
  const owned = await tx.assessmentManagementEvent.findFirst({
    where: { ...events, action: 'COGNITIVE_GIT_CONFIG_PUBLISHED' }, select: { id: true },
  })
  if (!owned) return true

  // Preserve native PUBLISHED status after Git withdrawal for attempts that
  // already started. New Bundles must have exact, currently approved admission.
  const receipt = await readGitCognitiveProfileSyncReceipt(tx, GIT_RELEASE_ACTOR_ID, configId, profile)
  if (!receipt?.artifactHash || !receipt.allowedProducts?.length) return false
  const products = exactStandardCombinationEntryProducts(receipt.allowedProducts)
  if (entries?.some(entry => !products.includes(entry))) return false
  for (const product of entries ?? products) {
    try {
      await readApprovedCognitiveProfileArtifact(tx, configId, profile, receipt.artifactHash, product)
      if (!entries) return true
    } catch (error) {
      if (!(error instanceof AdminPermissionError)) throw error
      if (entries) return false
    }
  }
  return Boolean(entries?.length)
}

export async function checkOnlineGitScaleRelease(
  tx: Prisma.TransactionClient,
  key: string,
  version: string,
  entries?: readonly StandardCombinationEntryProduct[],
  combinationHash?: string,
): Promise<{ online: boolean; missingEntries: StandardCombinationEntryProduct[] }> {
  assertAssessmentOperationallyActive({ family: 'SCALE', key, version })
  const source = getScaleInstrumentSource(key, version)
  if (!source?.executable || source.executable.releaseStatus === 'RETIRED') {
    return { online: false, missingEntries: [...(entries ?? [])] }
  }
  const contentHash = canonicalHash(scaleSourceAxisPayloads(source).content)
  const rows = await tx.$queryRaw<Array<{ id: string; combinationHash: string; releaseId: string | null; contentHash: string | null }>>`
    SELECT id, combination_hash AS "combinationHash", measurement_release->>'releaseId' AS "releaseId", measurement_release->>'contentHash' AS "contentHash"
    FROM survey_standard_releases WHERE tool_key = ${key} AND state = 'ONLINE'
      AND snapshot->>'instrumentVersion' = ${version}
      AND snapshot #>> '{parts,CONTENT,hash}' = ${contentHash}
      AND (${combinationHash ?? null}::text IS NULL OR combination_hash = ${combinationHash ?? null})
    ORDER BY id FOR SHARE
  `
  let online = false
  const pendingEntries = new Set(entries)
  for (const row of rows) {
    const release = row.releaseId && await getContentRelease(tx, row.releaseId, true)
    if (release && release.layer === 'MEASUREMENT' && release.family === 'SCALE' &&
      release.status === 'PUBLISHED' && release.contentHash === row.contentHash && release.content.instrumentVersion === version) {
      online = true
      for (const product of pendingEntries) {
        const policy = await readToolPolicy(tx, { resourceKey: `standard-release:${row.id}`, fingerprint: row.combinationHash }, 'ADMISSION_READ', product)
        if (policy.decision === 'APPROVED' && !policy.paused) pendingEntries.delete(product)
      }
      if (!pendingEntries.size) break
    }
  }
  return { online, missingEntries: [...pendingEntries] }
}

/** Git publication requires actual released dependencies as well as the package
 * compiler's exact selectors. Form slots are immutable inline context in Bundle. */
export async function assertGitBundleDependencies(tx: Prisma.TransactionClient, pack: DeclarativePackage, entries?: readonly StandardCombinationEntryProduct[]) {
  const slots = [...pack.manifest.definition.slots].sort((a, b) =>
    a.unitType.localeCompare(b.unitType) || a.instrumentKey.localeCompare(b.instrumentKey) ||
    a.instrumentVersion.localeCompare(b.instrumentVersion))
  for (const slot of slots) {
    const { instrumentKey: key, instrumentVersion: version } = slot
    if (slot.unitType === 'SCALE') {
      const checked = await checkOnlineGitScaleRelease(tx, key, version, entries, slot.standardCombinationHash)
      if (!checked.online) throw new Error('BUNDLE_GIT_SCALE_NOT_ONLINE:' + slot.slotKey)
      if (checked.missingEntries.length) throw new Error('BUNDLE_GIT_SCALE_ENTRY_NOT_APPROVED:' + slot.slotKey + ':' + checked.missingEntries.join(','))
    }
    if (slot.unitType === 'COGNITIVE') {
      const dependency = pack.manifest.cognitiveDependencies.find(value => value.slotKey === slot.slotKey)
      if (!dependency || dependency.configVersion !== version) throw new Error('BUNDLE_GIT_COGNITIVE_NOT_ONLINE:' + slot.slotKey)
      assertAssessmentOperationallyActive({ family: 'COGNITIVE', key, version: dependency.engineVersion, scoringVersion: dependency.scoringVersion })
      const [row] = await tx.$queryRaw<Array<{ id: string; measurementReleaseId: string | null; config: unknown }>>`
        SELECT id, measurement_release_id AS "measurementReleaseId", config FROM cognitive_test_configs
        WHERE test_type = ${key} AND config_version = ${dependency.configVersion}
          AND engine_version = ${dependency.engineVersion} AND scoring_version = ${dependency.scoringVersion}
          AND status = 'PUBLISHED'
        FOR SHARE
      `
      if (!row?.measurementReleaseId) throw new Error('BUNDLE_GIT_COGNITIVE_NOT_ONLINE:' + slot.slotKey)
      const release = await getContentRelease(tx, row.measurementReleaseId, true)
      const expected = prepareRelease(publishedCognitiveConfigMeasurement({
        testType: key, configVersion: version, engineVersion: dependency.engineVersion,
        scoringVersion: dependency.scoringVersion, config: row.config,
      }))
      if (!release || release.layer !== 'MEASUREMENT' || release.family !== 'COGNITIVE' ||
        release.status !== 'PUBLISHED' || release.key !== expected.key || release.version !== expected.version ||
        release.contentHash !== expected.contentHash || !await hasGitCognitiveAdmission(tx, row.id, dependency.profile, entries)) {
        throw new Error('BUNDLE_GIT_COGNITIVE_NOT_ONLINE:' + slot.slotKey)
      }
    }
    if (slot.unitType === 'SITUATIONAL') {
      await readStaticSjtMeasurementForStart(tx, { instrumentKey: key, instrumentVersion: version }, 'PUBLISH')
    }
  }
}
