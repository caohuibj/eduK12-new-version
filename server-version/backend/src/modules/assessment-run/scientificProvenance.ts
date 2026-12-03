import {assertEducationAssessmentExecutionSource} from './educationAssessmentExecution'
import {readPrivateFormExecutionSource} from './educationPrivateFormExecution'
import {prepareFrozenCompositionStart,readFrozenCompositionIdentity,type CheckedCompositionIdentity,type FrozenCompositionTrack} from './educationCompositionExecution'
import {readEducationScaleExecutionSource, type EducationScaleExecutionSource} from './educationScaleExecutionSource'
import { relationalEntryToRunPolicy, productionRunResourceAuthorityRegistry, type RunResourceAuthorityRegistry, type RunResourceFamily, type RunResourcePolicy } from './resourceAuthority'
import { Prisma } from '@prisma/client'
import { prisma } from '../../config/database'
import { canonicalHash } from '../assessment-runtime/canonical'

export type RunScientificMaturity = 'PILOT' | 'RESEARCH_READY' | 'RESEARCH_GRADE'

type Tx = Prisma.TransactionClient

export interface FrozenRunScientificProvenanceV1 {
  schemaVersion: 1
  resourceFamily: string
  resourceKey: string
  resourceVersion: string
  resourcePolicyHash: string
  scientificMaturity: RunScientificMaturity
}

export interface FrozenRunScientificRecord {
  scientificMaturity: RunScientificMaturity
  scientificProvenance: FrozenRunScientificProvenanceV1
  scientificProvenanceHash: string
  scientificFrozenAt: Date
}

export class RunScientificProvenanceError extends Error {
  constructor(public readonly code: string, message: string, public readonly statusCode = 409) {
    super(message)
    this.name = 'RunScientificProvenanceError'
  }
}

const MATURITIES = new Set<RunScientificMaturity>(['PILOT', 'RESEARCH_READY', 'RESEARCH_GRADE'])

export async function prepareCompositionScientificProvenance(track: FrozenCompositionTrack) {
  const identity = await prepareFrozenCompositionStart(track)
  if (!identity) return undefined
  const provenance: FrozenRunScientificProvenanceV1 = {
    schemaVersion: 1,
    resourceFamily: identity.policy.family,
    resourceKey: track.key,
    resourceVersion: track.version,
    resourcePolicyHash: track.policyHash,
    scientificMaturity: 'PILOT',
  }
  return { identity, provenance, hash: canonicalHash(provenance) }
}

export type PreparedCompositionProvenance = NonNullable<Awaited<ReturnType<typeof prepareCompositionScientificProvenance>>>

export type ScientificProvenanceKnownLockContext = {
  preparedComposition?: PreparedCompositionProvenance
  deferWrite?: boolean
  organizationId: string
  hasCampusActivity?: boolean
  hasHuiteacherLink?: boolean
  now?: Date
  alreadyLocked?: boolean
  /** Optional same-transaction pre-projected execution + track fields from lockExecutionEnvelope. */
  knownRow?: {
    organizationId: string
    resourceFamily: string
    resourceKey: string
    resourceVersion: string
    resourcePolicyHash: string | null
    frozenResourcePolicy: unknown | null
    scientificMaturity: RunScientificMaturity | null
    scientificProvenance: FrozenRunScientificProvenanceV1 | null
    scientificProvenanceHash: string | null
    scientificFrozenAt: Date | null
  }
}

export type FrozenRunScientificDetails = {
  record: FrozenRunScientificRecord
  pendingWrite?: boolean
  track: {
    organizationId: string
    school: boolean
    teacher: boolean
    resourceFamily: string
    resourceKey: string
    resourceVersion: string
    resourcePolicyHash: string | null
    frozenResourcePolicy: unknown | null
  }
  educationScaleSource?: EducationScaleExecutionSource
  educationAssessmentSource?: Awaited<ReturnType<typeof assertEducationAssessmentExecutionSource>>
  compositionIdentity?: CheckedCompositionIdentity
}

export const freezeRunExecutionScientificProvenanceWithDetailsInTransaction = async (
  tx: Tx,
  executionId: string,
  registry: RunResourceAuthorityRegistry = productionRunResourceAuthorityRegistry,
  knownContext?: ScientificProvenanceKnownLockContext,
): Promise<FrozenRunScientificDetails> => {
  const hasKnownLinks = knownContext?.alreadyLocked === true
    && typeof knownContext.hasCampusActivity === 'boolean'
    && typeof knownContext.hasHuiteacherLink === 'boolean'
  const rows = hasKnownLinks && knownContext?.knownRow
    ? [{
        ...knownContext.knownRow,
        school: knownContext.hasCampusActivity!,
        teacher: knownContext.hasHuiteacherLink!,
      }]
    : hasKnownLinks
    ? (await tx.$queryRaw<Array<{
        organizationId: string
        resourceFamily: string
        resourceKey: string
        resourceVersion: string
        resourcePolicyHash: string | null
        frozenResourcePolicy: unknown | null
        scientificMaturity: RunScientificMaturity | null
        scientificProvenance: FrozenRunScientificProvenanceV1 | null
        scientificProvenanceHash: string | null
        scientificFrozenAt: Date | null
      }>>`
        SELECT e."organization_id" AS "organizationId",
          t."resource_family" AS "resourceFamily", t."resource_key" AS "resourceKey",
          t."resource_version" AS "resourceVersion", t."resource_policy_hash" AS "resourcePolicyHash",
          t."frozen_resource_policy" AS "frozenResourcePolicy", e."scientific_maturity" AS "scientificMaturity",
          e."scientific_provenance" AS "scientificProvenance",
          e."scientific_provenance_hash" AS "scientificProvenanceHash",
          e."scientific_frozen_at" AS "scientificFrozenAt"
        FROM "assessment_run_executions" e
        JOIN "assessment_run_tracks" t
          ON t."organization_id" = e."organization_id" AND t."run_id" = e."run_id" AND t."id" = e."track_id"
        WHERE e."id" = ${executionId}
      `).map(r => ({
        ...r,
        school: knownContext!.hasCampusActivity!,
        teacher: knownContext!.hasHuiteacherLink!,
      }))
    : await tx.$queryRaw<Array<{
        organizationId:string
        school:boolean
        teacher:boolean
        resourceFamily: string
        resourceKey: string
        resourceVersion: string
        resourcePolicyHash: string | null
        frozenResourcePolicy: unknown | null
        scientificMaturity: RunScientificMaturity | null
        scientificProvenance: FrozenRunScientificProvenanceV1 | null
        scientificProvenanceHash: string | null
        scientificFrozenAt: Date | null
      }>>`
        SELECT e."organization_id" AS "organizationId",
          EXISTS(SELECT 1 FROM campus_activity_runs school WHERE school.organization_id=e.organization_id AND school.run_id=e.run_id) AS school,
          EXISTS(SELECT 1 FROM huiteacher_evaluation_run_links teacher WHERE teacher.organization_id=e.organization_id AND teacher.run_id=e.run_id) AS teacher,
          t."resource_family" AS "resourceFamily", t."resource_key" AS "resourceKey",
          t."resource_version" AS "resourceVersion", t."resource_policy_hash" AS "resourcePolicyHash",
          t."frozen_resource_policy" AS "frozenResourcePolicy", e."scientific_maturity" AS "scientificMaturity",
          e."scientific_provenance" AS "scientificProvenance",
          e."scientific_provenance_hash" AS "scientificProvenanceHash",
          e."scientific_frozen_at" AS "scientificFrozenAt"
        FROM "assessment_run_executions" e
        JOIN "assessment_run_tracks" t
          ON t."organization_id" = e."organization_id" AND t."run_id" = e."run_id" AND t."id" = e."track_id"
        WHERE e."id" = ${executionId}
        FOR UPDATE OF e
      `
  const row = rows[0]
  if (!row) throw new RunScientificProvenanceError('RUN_EXECUTION_NOT_FOUND', 'Run execution not found', 404)
  const trackSummary = {
    organizationId: row.organizationId,
    school: row.school,
    teacher: row.teacher,
    resourceFamily: row.resourceFamily,
    resourceKey: row.resourceKey,
    resourceVersion: row.resourceVersion,
    resourcePolicyHash: row.resourcePolicyHash,
    frozenResourcePolicy: row.frozenResourcePolicy,
  }
  const prepared = knownContext?.preparedComposition
  const matchingPreparation = prepared && prepared.identity.origin.organizationId === row.organizationId
    && prepared.provenance.resourceFamily === row.resourceFamily
    && prepared.provenance.resourceKey === row.resourceKey
    && prepared.provenance.resourceVersion === row.resourceVersion
    && prepared.provenance.resourcePolicyHash === row.resourcePolicyHash ? prepared : undefined
  // The dispatch source query checks the live publication and exact actor/track
  // binding before the transaction can commit.
  const preparedIdentity = matchingPreparation ? { tx, identity: matchingPreparation.identity } : undefined
  if (row.scientificMaturity && row.scientificProvenance && row.scientificProvenanceHash && row.scientificFrozenAt) {
    return {
      record: {
        scientificMaturity: row.scientificMaturity,
        scientificProvenance: row.scientificProvenance,
        scientificProvenanceHash: row.scientificProvenanceHash,
        scientificFrozenAt: row.scientificFrozenAt,
      },
      track: trackSummary,
      compositionIdentity: preparedIdentity,
    }
  }
  if (!row.resourcePolicyHash || !row.frozenResourcePolicy || typeof row.frozenResourcePolicy !== 'object') {
    throw new RunScientificProvenanceError('RUN_RESOURCE_POLICY_NOT_FROZEN', 'Run resource policy must be frozen before START', 409)
  }
  let educationScaleSource: EducationScaleExecutionSource | undefined
  let educationAssessmentSource: Awaited<ReturnType<typeof assertEducationAssessmentExecutionSource>> | undefined
  // Private resources intentionally cannot enter the generic registry. Derive
  // their baseline only from the exact immutable version bound to this real
  // product execution, not author roles or a caller-supplied trusted flag.
  const compositionIdentity = preparedIdentity ?? (row.resourceKey.startsWith('education-composition:')
    ? {tx,identity:await readFrozenCompositionIdentity(tx,{policy:row.frozenResourcePolicy as RunResourcePolicy,policyHash:row.resourcePolicyHash,
       organizationId:row.organizationId,key:row.resourceKey,version:row.resourceVersion})}
    : undefined)
  const current = compositionIdentity
    ? compositionIdentity.identity.policy
    : row.resourceKey.startsWith('private-form:')
    ? relationalEntryToRunPolicy((await readPrivateFormExecutionSource(tx,{executionId})).resourceEntry)
    : row.resourceKey.startsWith('private-scale:') ? await (async () => {
    if(row.resourceFamily!=='SCALE'||row.school===row.teacher)
      throw new RunScientificProvenanceError('RUN_PRIVATE_SOURCE_CONTEXT_INVALID','Private Scale requires its actual education workflow')
    const source=await readEducationScaleExecutionSource(tx,{product:row.school?'SCHOOL':'TEACHER',
      organizationId:row.organizationId,resourceKey:row.resourceKey,resourceVersion:row.resourceVersion,purpose:'EXISTING_EXECUTION'})
    const policy=relationalEntryToRunPolicy(source.resourceEntry)
    if(source.sourceKind!=='AUTHOR_PRIVATE'||canonicalHash(row.frozenResourcePolicy)!==row.resourcePolicyHash
      ||canonicalHash(policy)!==row.resourcePolicyHash)
      throw new RunScientificProvenanceError('RUN_PRIVATE_SOURCE_POLICY_MISMATCH','Private Scale source differs from the published frozen policy')
    educationScaleSource = source
    return policy
  })() : row.resourceKey.startsWith('education-assessment:') ? await (async()=>{
    const frozen=row.frozenResourcePolicy as RunResourcePolicy
    if(frozen.runtimeLaunchTarget?.kind!=='COMPOSITE')throw new RunScientificProvenanceError('RUN_RESOURCE_RUNTIME_UNAVAILABLE','Missing frozen runtime')
    const source=await assertEducationAssessmentExecutionSource(tx,{executionId,compositeId:frozen.runtimeLaunchTarget.ref,purpose:'NEW_START'})
    educationAssessmentSource = source
    return relationalEntryToRunPolicy(source.entry)
  })() : row.resourceKey.startsWith('student-development-rehearsal:') ? await (async () => {
    const { readRehearsalResource } = await import('../student-development/rehearsal-resource')
    const ref = { family: row.resourceFamily, key: row.resourceKey, version: row.resourceVersion }
    const { policy } = await readRehearsalResource(tx, ref)
    if (canonicalHash(policy) !== row.resourcePolicyHash || canonicalHash(row.frozenResourcePolicy) !== row.resourcePolicyHash)
      throw new RunScientificProvenanceError('RUN_RESOURCE_POLICY_MISMATCH', 'School rehearsal differs from its frozen policy')
    return policy
  })() : await registry.resolveExact({ family: row.resourceFamily as RunResourceFamily, key: row.resourceKey, version: row.resourceVersion })
  const maturity = current.scientificMaturity
  if (typeof maturity !== 'string' || !MATURITIES.has(maturity as RunScientificMaturity)) {
    throw new RunScientificProvenanceError('RUN_SCIENCE_MATURITY_INVALID', 'frozen resource policy has no valid scientific maturity', 409)
  }
  const provenance: FrozenRunScientificProvenanceV1 = matchingPreparation?.provenance ?? {
    schemaVersion: 1,
    resourceFamily: row.resourceFamily,
    resourceKey: row.resourceKey,
    resourceVersion: row.resourceVersion,
    resourcePolicyHash: row.resourcePolicyHash,
    scientificMaturity: maturity as RunScientificMaturity,
  }
  const hash = matchingPreparation?.hash ?? canonicalHash(provenance)
  const frozenAt = knownContext?.now
    ?? (await tx.$queryRaw<Array<{ now: Date }>>`SELECT transaction_timestamp() AS "now"`)[0].now
  if (knownContext?.deferWrite) return {
    record: { scientificMaturity: maturity as RunScientificMaturity, scientificProvenance: provenance,
      scientificProvenanceHash: hash, scientificFrozenAt: frozenAt },
    pendingWrite: true, track: trackSummary, compositionIdentity, educationScaleSource, educationAssessmentSource,
  }
  const payload = JSON.stringify(provenance)
  const updated = await tx.$queryRaw<FrozenRunScientificRecord[]>`
    UPDATE "assessment_run_executions"
    SET "scientific_maturity" = ${provenance.scientificMaturity},
        "scientific_provenance" = ${payload}::jsonb,
        "scientific_provenance_hash" = ${hash},
        "scientific_frozen_at" = ${frozenAt},
        "updated_at" = ${frozenAt}
    WHERE "id" = ${executionId} AND "scientific_provenance_hash" IS NULL
    RETURNING "scientific_maturity" AS "scientificMaturity",
      "scientific_provenance" AS "scientificProvenance",
      "scientific_provenance_hash" AS "scientificProvenanceHash",
      "scientific_frozen_at" AS "scientificFrozenAt"
  `
  if (!updated[0]) {
    throw new RunScientificProvenanceError('RUN_SCIENCE_FREEZE_CONFLICT', 'scientific provenance changed concurrently', 409)
  }
  return { record: updated[0], track: trackSummary, educationScaleSource, educationAssessmentSource, compositionIdentity }
}

export const freezeRunExecutionScientificProvenanceInTransaction = async (
  tx: Tx,
  executionId: string,
  registry: RunResourceAuthorityRegistry = productionRunResourceAuthorityRegistry,
  knownContext?: ScientificProvenanceKnownLockContext,
): Promise<FrozenRunScientificRecord> => (
  await freezeRunExecutionScientificProvenanceWithDetailsInTransaction(tx, executionId, registry, knownContext)
).record

export const freezeRunExecutionScientificProvenance = (
  executionId: string,
  registry: RunResourceAuthorityRegistry = productionRunResourceAuthorityRegistry,
): Promise<FrozenRunScientificRecord> => prisma.$transaction((tx) => (
  freezeRunExecutionScientificProvenanceInTransaction(tx, executionId, registry)
))
