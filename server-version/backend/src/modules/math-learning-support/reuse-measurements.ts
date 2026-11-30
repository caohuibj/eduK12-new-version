import { randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import type { AudienceDisclosurePolicyV1 } from '../scale/policy/types'
import { canonicalHash } from '../assessment-runtime/canonical'
import type { CompositePublicationScaleSlot } from '../assessment-runtime/composite-publication-plan'
import { compileScaleRuntime } from '../assessment-runtime/compiler'
import { selectedConfigurationPointer, selectedConfigurationPointerSchema } from '../assessment-authorization/standard-configuration-binding'
import { resolveEducationToolAuthoringContext } from '../education-tools/access'
import { educationCompositionAdministrationForEntry } from '../education-tools/private-tool.composition-contracts'
import type { PrivateToolContext } from '../education-tools/private-tool.contracts'
import { readEducationPublicUse } from '../education-tools/public-source.catalog'
import { readEducationPublicSourceHeaders } from '../education-tools/public-source.headers'
import { educationPublicSourceKey, parseEducationPublicSourceKey } from '../education-tools/public-source.identity'
import { readEducationStandardSources, type EducationStandardLeaf } from '../education-tools/public-source.standard'
import { resolveAudienceDisclosure } from '../scale/policy/disclosure'
import { frozenTripletInstruction, registeredParts } from '../survey/standard-triplet.model'
import type { MathSupportTool } from './catalog'
import type { MathSupportSlot } from './compile'

const id = z.string().guid()
const digest = z.string().regex(/^[a-f0-9]{64}$/)
export const mathSupportReusePinSchema = z.object({
  sourceKey: z.string().max(240).refine(key => parseEducationPublicSourceKey(key) !== null),
  grantId: id, grantVersion: z.number().int().positive(), holderId: id,
  selectedBinding: selectedConfigurationPointerSchema.optional(),
}).strict()
export type MathSupportReusePin = z.infer<typeof mathSupportReusePinSchema>

type StandardHeader = { id: string; toolKey: string; combinationHash: string; contentHash: string; reportHash: string; contentVersion: string; reportVersion: string }

function exactSourceIdentities(tool: MathSupportTool) {
  const { toolKey, contentVersion, scoringVersion, reportVersion } = tool
  if (!toolKey || !contentVersion || !scoringVersion || !reportVersion) return null
  const source = registeredParts(toolKey).filter(part => part.sourceVersion === contentVersion)
  const content = source.find(part => part.axis === 'CONTENT' && part.version === contentVersion + ':' + scoringVersion)
  const reports = source.filter(part => part.axis === 'REPORT' && part.version === reportVersion)
  return content && reports.length ? { content, reports } : null
}

export function matchesMathSupportStandardVersion(tool: MathSupportTool, source: Omit<StandardHeader, 'id' | 'combinationHash'>) {
  const registered = exactSourceIdentities(tool)
  return source.toolKey === tool.toolKey && source.contentVersion === tool.contentVersion && source.reportVersion === tool.reportVersion
    && Boolean(registered?.content.hash === source.contentHash && registered.reports.some(part => part.hash === source.reportHash))
}

export async function mathSupportReuseAuthor(tx: Prisma.TransactionClient, schoolId: string, holderId: string) {
  const context: PrivateToolContext = { entry: 'SCHOOL', organizationId: schoolId, principal: { userId: holderId, accountDomain: 'SCHOOL' } }
  const current = await resolveEducationToolAuthoringContext(context, tx)
  return current ? context : null
}

export async function discoverMathSupportScalePins(tx: Prisma.TransactionClient, input: {
  schoolId: string; holderId: string; slots: readonly MathSupportSlot[]; choices?: Readonly<Record<string, string>>
}) {
  const slots = input.slots.filter(slot => slot.state === 'READY_TO_RESOLVE' && slot.tool.origin === 'REUSE' && slot.tool.kind === 'SCALE'
    && slot.tool.assignmentEnabled !== false)
  const pins: Record<string, MathSupportReusePin> = {}
  const available: Record<string, Array<{ sourceKey: string; title: string }>> = {}
  if (!slots.length) return { pins, available }
  const context = await mathSupportReuseAuthor(tx, input.schoolId, input.holderId)
  if (!context) return { pins, available }
  const rows = await tx.$queryRaw<StandardHeader[]>`
    SELECT id, tool_key AS "toolKey", combination_hash AS "combinationHash",
      snapshot#>>'{parts,CONTENT,hash}' AS "contentHash", snapshot#>>'{parts,REPORT,hash}' AS "reportHash",
      snapshot#>>'{parts,CONTENT,sourceVersion}' AS "contentVersion", snapshot#>>'{parts,REPORT,version}' AS "reportVersion"
    FROM survey_standard_releases
    WHERE state = 'ONLINE' AND tool_key = ANY(${slots.map(slot => slot.tool.toolKey!)}::text[])
      AND EXISTS (SELECT 1 FROM survey_tool_policies WHERE product = 'SCHOOL' AND decision = 'APPROVED' AND NOT paused
        AND resource_key = 'standard-release:' || survey_standard_releases.id AND fingerprint = combination_hash)
    ORDER BY tool_key, id LIMIT 128
  `
  const candidates = slots.flatMap(slot => rows.filter(row => matchesMathSupportStandardVersion(slot.tool, row)).map(row => ({
    slotKey: slot.slotKey, source: { kind: 'STANDARD_SCALE' as const, id: row.id, hash: row.combinationHash },
  })))
  const keys = candidates.map(row => educationPublicSourceKey(row.source))
  const [headers, grants] = await Promise.all([
    readEducationPublicSourceHeaders(tx, candidates.map(row => row.source), false, 'SCHOOL'),
    readEducationPublicUse(tx, context, keys),
  ])
  for (const slot of slots) {
    // The existing source ledger accepts an exact use grant. Multiple otherwise
    // eligible combinations need an explicit selection before a pin can exist.
    const matching = candidates.filter(candidate => {
      const key = educationPublicSourceKey(candidate.source)
      return candidate.slotKey === slot.slotKey && headers.get(key)?.nativeAvailable && grants.has(key)
    })
    const options = matching.map(candidate => educationPublicSourceKey(candidate.source))
    if (options.length) available[slot.slotKey] = options.map(sourceKey => ({ sourceKey, title: headers.get(sourceKey)!.title }))
    const preferred = input.choices?.[slot.slotKey]
    const sourceKey = preferred ? options.find(key => key === preferred) : options.length === 1 ? options[0] : undefined
    if (!sourceKey) continue
    const grant = grants.get(sourceKey)!
    pins[slot.slotKey] = { sourceKey, grantId: grant.grantId, grantVersion: grant.grantVersion, holderId: input.holderId,
      ...(grant.selectedBinding ? { selectedBinding: selectedConfigurationPointer(grant.selectedBinding) } : {}) }
  }
  return { pins, available }
}

export async function readMathSupportScalePins(tx: Prisma.TransactionClient, input: {
  schoolId: string; holderId: string; pins: Readonly<Record<string, MathSupportReusePin>>; slots: readonly MathSupportSlot[]
}, options: { lock: boolean; withMaterials: boolean }) {
  const result = new Map<string, EducationStandardLeaf>()
  const entries = Object.entries(input.pins)
  if (!entries.length) return { valid: true as const, materials: result }
  const context = await mathSupportReuseAuthor(tx, input.schoolId, input.holderId)
  if (!context) return { valid: false as const, materials: result }
  const expected = new Map<string, readonly NonNullable<MathSupportReusePin['selectedBinding']>[]>()
  const parsed = entries.flatMap(([slotKey, pin]) => {
    const source = parseEducationPublicSourceKey(pin.sourceKey)
    const tool = input.slots.find(slot => slot.slotKey === slotKey && slot.state === 'READY_TO_RESOLVE')?.tool
    if (!source || source.kind !== 'STANDARD_SCALE' || pin.holderId !== input.holderId || tool?.origin !== 'REUSE' || tool.kind !== 'SCALE') return []
    if (pin.selectedBinding) expected.set(pin.sourceKey, [pin.selectedBinding])
    return [{ slotKey, pin, source, tool }]
  })
  if (parsed.length !== entries.length) return { valid: false as const, materials: result }
  const schoolPolicy = await tx.$queryRaw<{ resource_key: string; fingerprint: string }[]>`
    SELECT resource_key, fingerprint FROM survey_tool_policies
    WHERE product = 'SCHOOL' AND decision = 'APPROVED' AND NOT paused
      AND resource_key = ANY(${parsed.map(row => 'standard-release:' + row.source.id)}::text[])
  `
  if (parsed.some(({ source }) => !schoolPolicy.some(row => row.resource_key === 'standard-release:' + source.id && row.fingerprint === source.hash)))
    return { valid: false as const, materials: result }
  const exists = await readEducationPublicSourceHeaders(tx, parsed.map(row => row.source), options.lock, 'SCHOOL')
  if (parsed.some(({ pin }) => !exists.get(pin.sourceKey)?.nativeAvailable)) return { valid: false as const, materials: result }
  const grants = await readEducationPublicUse(tx, context, parsed.map(row => row.pin.sourceKey), options.lock, expected, true)
  if (parsed.some(({ pin }) => {
    const grant = grants.get(pin.sourceKey)
    return grant?.grantId !== pin.grantId || grant.grantVersion !== pin.grantVersion
  })) return { valid: false as const, materials: result }
  if (!options.withMaterials) return { valid: true as const, materials: result }
  const materials = await readEducationStandardSources(tx, parsed.map(({ source }) => ({ versionId: source.id, contentHash: source.hash })),
    educationCompositionAdministrationForEntry('SCHOOL'))
  for (const { slotKey, source, tool } of parsed) {
    const material = materials.get(source.id)
    if (!material || !isExactMaterial(tool, material)) return { valid: false as const, materials: new Map<string, EducationStandardLeaf>() }
    result.set(slotKey, material)
  }
  return { valid: true as const, materials: result }
}

function isExactMaterial(tool: MathSupportTool, material: EducationStandardLeaf) {
  const snapshot = material.row.snapshot
  return matchesMathSupportStandardVersion(tool, {
    toolKey: snapshot.toolKey, contentVersion: snapshot.instrumentVersion, reportVersion: snapshot.parts.REPORT.version,
    contentHash: snapshot.parts.CONTENT.hash, reportHash: snapshot.parts.REPORT.hash,
  }) && snapshot.definition.scoring.scoringVersion === tool.scoringVersion
}

/** School uses the selected original scorer. Reports from this scene only use the native raw scores that the combination permits. */
export function buildMathSupportReusedScale(position: number, slotKey: string, material: EducationStandardLeaf): CompositePublicationScaleSlot {
  const { scale } = material
  const snapshot = material.row.snapshot
  const policy = snapshot.effectiveDisclosure
    ?? snapshot.parts.CONTENT.reference.metadata.disclosure as AudienceDisclosurePolicyV1
  return {
    unitType: 'SCALE', slotKey, position, itemId: randomUUID(), scaleId: scale.id, scaleCode: scale.code, instrumentClass: 'STANDARD',
    instrumentKey: snapshot.toolKey, instrumentVersion: snapshot.instrumentVersion, title: snapshot.title, name: snapshot.title,
    instruction: frozenTripletInstruction(snapshot)?.text ?? null, definition: snapshot.definition, required: false,
    definitionHash: canonicalHash(snapshot.definition), referenceSets: [],
    compiledRuntime: compileScaleRuntime({
      instrumentKey: snapshot.toolKey, instrumentVersion: snapshot.instrumentVersion, definition: snapshot.definition,
    }),
    mathSupportReuse: {
      combinationId: material.row.id, combinationHash: material.row.combination_hash,
      parameterVersion: snapshot.parts.PARAMETERS.version, reportVersion: snapshot.parts.REPORT.version,
      respondent: material.descriptor.respondentDisclosure,
      teacher: resolveAudienceDisclosure(policy, 'teacher'),
      research: resolveAudienceDisclosure(policy, 'researcher'),
    },
  }
}
