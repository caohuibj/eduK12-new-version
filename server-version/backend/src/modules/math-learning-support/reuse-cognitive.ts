import { randomUUID } from 'node:crypto'
import { Prisma, type CognitiveTestConfig } from '@prisma/client'
import { canonicalHash } from '../assessment-runtime/canonical'
import type { CompositePublicationCognitiveSlot } from '../assessment-runtime/composite-publication-plan'
import { compileCognitiveRuntime } from '../assessment-runtime/compiler'
import { selectedConfigurationPointer } from '../assessment-authorization/standard-configuration-binding'
import { getCognitiveRegistryEntry } from '../cognitive/cognitive.registry'
import { cognitiveSeeds } from '../cognitive/generated/seeds'
import { freezeAssignmentProfile, readFrozenReport } from '../cognitive/profile-freeze'
import { getCognitiveV2TaskDefinition } from '../cognitive/v2/registry'
import { createSessionConfigSnapshot } from '../cognitive/v2/session-snapshot'
import { isAssessmentOperationallyPaused } from '../assessment-governance/operational-hold'
import { readEducationCognitiveSources, educationCognitiveLeafKey, type EducationCognitiveLeaf } from '../education-tools/native-source.cognitive'
import { readEducationPublicUse } from '../education-tools/public-source.catalog'
import { readEducationPublicSourceHeaders } from '../education-tools/public-source.headers'
import { educationPublicSourceKey, parseEducationPublicSourceKey } from '../education-tools/public-source.identity'
import type { MathSupportTool } from './catalog'
import type { MathSupportSlot } from './compile'
import { mathSupportReuseAuthor, type MathSupportReusePin } from './reuse-measurements'

type SourceHeader = { id: string; testType: string; configVersion: string; engineVersion: string; scoringVersion: string; measurementHash: string; artifactHash: string | null; approvedConfigHash: string | null }

function matchesIdentity(tool: MathSupportTool, row: Pick<SourceHeader, 'testType' | 'engineVersion' | 'configVersion' | 'scoringVersion'>) {
  return tool.kind === 'COGNITIVE' && tool.origin === 'REUSE' && tool.profile === 'standard'
    && row.testType === tool.testType && row.configVersion === tool.configVersion
    && row.engineVersion === tool.engineVersion && row.scoringVersion === tool.scoringVersion
}

export function matchesMathSupportCognitiveConfig(tool: MathSupportTool, config: Pick<CognitiveTestConfig,
  'testType' | 'engineVersion' | 'scoringVersion' | 'configVersion' | 'config'>) {
  if (!matchesIdentity(tool, config)) return false
  const seed = cognitiveSeeds.find(candidate => matchesIdentity(tool, candidate))
  const entry = getCognitiveRegistryEntry(config.testType, config.engineVersion, config.scoringVersion)
  if (!seed || !entry) return false
  const candidate = entry.configSchema.safeParse(config.config)
  const expected = entry.configSchema.safeParse(seed.config)
  return candidate.success && expected.success && canonicalHash(candidate.data) === canonicalHash(expected.data)
}

async function headersFor(tx: Prisma.TransactionClient, tools: readonly MathSupportTool[]) {
  if (!tools.length) return []
  return tx.$queryRaw<SourceHeader[]>`
    SELECT c.id, c.test_type AS "testType", c.config_version AS "configVersion", c.engine_version AS "engineVersion",
      c.scoring_version AS "scoringVersion", m.content_hash AS "measurementHash", NULL::text AS "artifactHash", NULL::text AS "approvedConfigHash"
    FROM cognitive_test_configs c
    JOIN measurement_content_releases m ON m.id = c.measurement_release_id
    WHERE c.status = 'PUBLISHED' AND c.test_type = ANY(${tools.map(tool => tool.testType!)}::text[])
      AND m.layer = 'MEASUREMENT' AND m.family = 'COGNITIVE' AND m.status = 'PUBLISHED' AND m.scope->>'kind' = 'PLATFORM'
    UNION ALL
    SELECT c.id, c.test_type, c.config_version, c.engine_version, c.scoring_version, m.content_hash, p.fingerprint, approval.metadata#>>'{configuration,resolvedConfigHash}'
    FROM cognitive_test_configs c
    JOIN measurement_content_releases m ON m.id = c.measurement_release_id
    JOIN survey_tool_policies p ON p.resource_key = 'cognitive-profile:' || c.id || ':standard'
      AND p.product = 'SCHOOL' AND p.decision = 'APPROVED' AND NOT p.paused
    JOIN assessment_management_events approval ON approval.action = 'COGNITIVE_PROFILE_APPROVED'
      AND approval.resource_id = c.id AND approval.metadata->>'artifactHash' = p.fingerprint
      AND approval.metadata->>'artifactFormatVersion' = '2'
    WHERE c.status = 'PUBLISHED' AND c.test_type = ANY(${tools.map(tool => tool.testType!)}::text[])
      AND m.layer = 'MEASUREMENT' AND m.family = 'COGNITIVE' AND m.status = 'PUBLISHED' AND m.scope->>'kind' = 'PLATFORM'
    LIMIT 128
  `
}

function publicSource(header: SourceHeader) {
  return { kind: header.artifactHash ? 'COGNITIVE_PROFILE' as const : 'COGNITIVE_CONFIG' as const,
    id: header.id, hash: header.artifactHash ?? header.measurementHash }
}

export async function discoverMathSupportCognitivePins(tx: Prisma.TransactionClient, input: {
  schoolId: string; holderId: string; slots: readonly MathSupportSlot[]; choices?: Readonly<Record<string, string>>
}) {
  const wanted = input.slots.filter(slot => slot.state === 'READY_TO_RESOLVE' && slot.tool.kind === 'COGNITIVE' && slot.tool.origin === 'REUSE')
  const pins: Record<string, MathSupportReusePin> = {}
  const available: Record<string, Array<{ sourceKey: string; title: string }>> = {}
  if (!wanted.length) return { pins, available }
  const context = await mathSupportReuseAuthor(tx, input.schoolId, input.holderId)
  if (!context) return { pins, available }
  const rows = await headersFor(tx, wanted.map(slot => slot.tool))
  const keys = rows.map(header => educationPublicSourceKey(publicSource(header)))
  const grants = await readEducationPublicUse(tx, context, keys)
  const authorized = rows.filter(header => grants.has(educationPublicSourceKey(publicSource(header))))
  const configs = await tx.cognitiveTestConfig.findMany({ where: { id: { in: [...new Set(authorized.map(header => header.id))] } } })
  const draftCandidates = authorized.filter(header => {
    const exact = wanted.find(slot => matchesIdentity(slot.tool, header))
    const config = configs.find(item => item.id === header.id)
    if (!exact || !config || !matchesMathSupportCognitiveConfig(exact.tool, config)) return false
    if (!header.artifactHash) return true
    const entry = getCognitiveRegistryEntry(config.testType, config.engineVersion, config.scoringVersion)!
    const expected = freezeAssignmentProfile({ entry, baseConfig: entry.configSchema.parse(config.config), profile: 'standard' })
    return header.approvedConfigHash === expected.resolvedConfigHash
  })
  const visible = await readEducationPublicSourceHeaders(tx, draftCandidates.map(publicSource), false, 'SCHOOL')
  for (const slot of wanted) {
    const current = draftCandidates.filter(header => matchesIdentity(slot.tool, header)
      && visible.get(educationPublicSourceKey(publicSource(header)))?.nativeAvailable)
    const matched = [...new Set(current.map(header => educationPublicSourceKey(publicSource(header))))]
    if (matched.length) available[slot.slotKey] = matched.map(sourceKey => ({ sourceKey, title: visible.get(sourceKey)!.title }))
    const choice = input.choices?.[slot.slotKey]
    const have = choice ? matched.find(key => choice === key) : matched.length === 1 ? matched[0] : undefined
    if (!have) continue
    const grant = grants.get(have)!
    pins[slot.slotKey] = { sourceKey: have, grantId: grant.grantId, grantVersion: grant.grantVersion, holderId: input.holderId,
      ...(grant.selectedBinding ? { selectedBinding: selectedConfigurationPointer(grant.selectedBinding) } : {}) }
  }
  return { pins, available }
}

export async function readMathSupportCognitivePins(tx: Prisma.TransactionClient, input: {
  schoolId: string; holderId: string; slots: readonly MathSupportSlot[]; pins: Readonly<Record<string, MathSupportReusePin>>
}, options: { lock: boolean; withMaterials: boolean }) {
  const materials = new Map<string, EducationCognitiveLeaf>()
  const entries = Object.entries(input.pins)
  if (!entries.length) return { valid: true, materials }
  const author = await mathSupportReuseAuthor(tx, input.schoolId, input.holderId)
  if (!author) return { valid: false, materials }
  const expected = new Map<string, readonly NonNullable<MathSupportReusePin['selectedBinding']>[]>()
  const parsed = entries.flatMap(([slotKey, pin]) => {
    const source = parseEducationPublicSourceKey(pin.sourceKey)
    const tool = input.slots.find(slot => slot.slotKey === slotKey && slot.state === 'READY_TO_RESOLVE')?.tool
    if (!source || !['COGNITIVE_CONFIG', 'COGNITIVE_PROFILE'].includes(source.kind) || pin.holderId !== input.holderId
      || tool?.kind !== 'COGNITIVE' || tool.origin !== 'REUSE'
      || isAssessmentOperationallyPaused({ family: 'COGNITIVE', key: tool.testType!, version: tool.configVersion! })) return []
    if (pin.selectedBinding) expected.set(pin.sourceKey, [pin.selectedBinding])
    return [{ slotKey, source, pin, tool }]
  })
  if (parsed.length !== entries.length) return { valid: false, materials }
  const headers = await readEducationPublicSourceHeaders(tx, parsed.map(row => row.source), options.lock, 'SCHOOL')
  if (parsed.some(row => !headers.get(row.pin.sourceKey)?.nativeAvailable)) return { valid: false, materials }
  const grants = await readEducationPublicUse(tx, author, parsed.map(row => row.pin.sourceKey), options.lock, expected, true)
  if (parsed.some(({ pin }) => {
    const grant = grants.get(pin.sourceKey)
    return grant?.grantId !== pin.grantId || grant.grantVersion !== pin.grantVersion
  })) return { valid: false, materials }
  if (!options.withMaterials) return { valid: true, materials }
  const sources = parsed.map(({ source, pin }) => ({
    provider: 'COGNITIVE_CONFIG' as const, kind: 'COGNITIVE' as const, profile: 'standard' as const, versionId: source.id,
    contentHash: source.kind === 'COGNITIVE_PROFILE' ? headers.get(pin.sourceKey)!.versions.measurementHash! : source.hash,
    ...(source.kind === 'COGNITIVE_PROFILE' ? { artifactHash: source.hash, selectedBinding: pin.selectedBinding } : {}),
  }))
  const loaded = await readEducationCognitiveSources(tx, author, sources)
  for (const [{ slotKey, tool }, source] of parsed.map((row, index) => [row, sources[index]] as const)) {
    const leaf = loaded.get(educationCognitiveLeafKey(source))
    if (!leaf || !matchesMathSupportCognitiveConfig(tool, leaf.config)) return { valid: false, materials: new Map<string, EducationCognitiveLeaf>() }
    const entry = getCognitiveRegistryEntry(leaf.config.testType, leaf.config.engineVersion, leaf.config.scoringVersion)!
    const original = freezeAssignmentProfile({ entry, baseConfig: entry.configSchema.parse(leaf.config.config), profile: 'standard' })
    const report = readFrozenReport(leaf.freeze.resolvedReportSnapshotEncrypted)
    const resolved = leaf.freeze.resolvedConfig as { report?: { reportVersion?: string; referenceMode?: string } }
    if (leaf.freeze.resolvedConfigHash !== original.resolvedConfigHash || !report || report.profile !== 'standard'
      || resolved.report?.reportVersion !== tool.reportVersion || resolved.report?.referenceMode !== 'none')
      return { valid: false, materials: new Map<string, EducationCognitiveLeaf>() }
    materials.set(slotKey, leaf)
  }
  return { valid: true, materials }
}

export function buildMathSupportReusedCognitive(input: { position: number; slotKey: string; material: EducationCognitiveLeaf; frozenAt: string }): CompositePublicationCognitiveSlot {
  const { config, freeze, descriptor } = input.material
  const definition = getCognitiveV2TaskDefinition(config.testType, config.engineVersion, config.scoringVersion)
  if (!definition) throw new Error('Missing approved native cognitive runtime')
  const compiledRuntime = compileCognitiveRuntime({ definition, instrumentVersion: config.engineVersion })
  const sessionSnapshot = createSessionConfigSnapshot({
    definition, configVersion: config.configVersion, config: freeze.resolvedConfig,
    frozenAt: new Date(input.frozenAt), runtime: { runtimeGeneration: 'UNIFIED_V1', compiledRuntime },
  })
  return {
    unitType: 'COGNITIVE', slotKey: input.slotKey, itemId: randomUUID(), testType: config.testType, title: config.name,
    position: input.position, required: true, definitionHash: canonicalHash(sessionSnapshot), resolvedConfigHash: freeze.resolvedConfigHash,
    profile: 'standard', sessionSnapshot, compiledRuntime, frozenReport: readFrozenReport(freeze.resolvedReportSnapshotEncrypted), referenceSets: [],
    mathSupportReusedCognitive: { configId: config.id, sourceHash: descriptor.artifactHash ?? descriptor.contentHash },
  }
}
