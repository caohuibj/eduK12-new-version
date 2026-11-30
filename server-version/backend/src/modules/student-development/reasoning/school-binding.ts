import type { Prisma } from '@prisma/client'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { decodeCompositeUnitSeeds } from '../../assessment-runtime/composite-final.codec'
import { loadCompositePublicationPlan } from '../../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../../assessment-runtime/public-templates'
import { StudentDevelopmentProtocolError } from '../private-bank'
import { reasoningConfigSchema, reasoningConfigVersion, reasoningTaskFromIdentity, type ReasoningConfig } from './identity'
import type { ReasoningBank, ReasoningTask } from './materials'
import { freezeReasoningPlan, type ReasoningPlan } from './protocol'

import { assertReasoningConfig } from './binding'

function mismatch(): never { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }

type ScopeRow = {
  id: string
  organizationId: string
  runId: string
  subjectActorId: string
}
type PriorRow = {
  id: string
  publicationHash: string
  seedEnvelope: string
  epoch: number
  bundleId: string
}

/**
 * Organization Run allocates a separate AssessmentEpisode for each track.
 * The frozen actor snapshot within that same run is the cross-track case key.
 */
export async function bindSchoolReasoningPlan(tx: Prisma.TransactionClient, input: {
  attemptId: string
  executionId: string
  assignmentId: string
  actorId: string
  organizationId: string
  task: ReasoningTask
  config: ReasoningConfig
  seed: string
  materials: ReasoningBank
}) {
  const { attemptId, executionId, assignmentId, actorId, organizationId, task, config, seed, materials } = input
  const [caseRow] = await tx.$queryRaw<ScopeRow[]>`
    SELECT e.id, e.organization_id AS "organizationId", e.run_id AS "runId",
      e.subject_actor_snapshot_id AS "subjectActorId"
    FROM assessment_run_executions e
    JOIN composite_assessment_attempts p ON p.id = e.runtime_binding_ref
    JOIN assessment_run_actor_snapshots actor ON actor.id = e.subject_actor_snapshot_id
      AND actor.organization_id = e.organization_id AND actor.run_id = e.run_id
    JOIN relational_assessment_assignments a ON a.id = e.relational_assignment_id
      AND a.episode_id = p.episode_id AND a.subject_user_id = ${actorId} AND a.respondent_user_id = ${actorId}
    WHERE e.id = ${executionId} AND a.id = ${assignmentId} AND e.organization_id = ${organizationId}
      AND e.status = 'STARTED' AND e.runtime_binding_kind = 'COMPOSITE' AND p.id = ${attemptId}
      AND p.assignment_ref = a.id AND p.user_id = ${actorId} AND p.subject_user_id = ${actorId}
      AND e.subject_actor_snapshot_id = e.respondent_actor_snapshot_id AND actor.user_id = ${actorId}
  `
  if (!caseRow) return mismatch()
  const scope = { task, band: config.band, form: config.form, seed,
    caseBinding: canonicalHash([caseRow.organizationId, caseRow.runId, caseRow.subjectActorId]) }
  if (config.phase === 'G_A') return { plan: freezeReasoningPlan(materials, scope, config.phase) }

  const previous = await tx.$queryRaw<PriorRow[]>`
    SELECT p.id, p.publication_hash AS "publicationHash", p.unit_seeds_encrypted AS "seedEnvelope",
      p.attempt_epoch AS epoch, p.composite_assessment_id AS "bundleId"
    FROM assessment_run_executions e
    JOIN composite_assessment_attempts p ON p.id = e.runtime_binding_ref
    JOIN relational_assessment_assignments a ON a.id = e.relational_assignment_id
      AND a.episode_id = p.episode_id AND a.subject_user_id = ${actorId} AND a.respondent_user_id = ${actorId}
    WHERE e.organization_id = ${organizationId} AND e.run_id = ${caseRow.runId}
      AND e.subject_actor_snapshot_id = ${caseRow.subjectActorId} AND e.respondent_actor_snapshot_id = ${caseRow.subjectActorId}
      AND e.runtime_binding_kind = 'COMPOSITE' AND e.id <> ${caseRow.id} AND p.assignment_ref = a.id
      AND p.user_id = ${actorId} AND p.subject_user_id = ${actorId}
      AND p.publication_hash IS NOT NULL AND p.unit_seeds_encrypted IS NOT NULL
      AND p.started_at <= (SELECT started_at FROM composite_assessment_attempts WHERE id = ${attemptId})
    LIMIT 201
  `
  if (previous.length > 200) return mismatch()
  let prior: ReasoningPlan | undefined
  for (const row of previous) {
    const publication = await loadCompositePublicationPlan(row.publicationHash, publicTemplatesForDatabase(tx))
    if (publication.compositeId !== row.bundleId) return mismatch()
    for (const slot of publication.slots) {
      if (slot.unitType !== 'COGNITIVE' || task !== reasoningTaskFromIdentity(slot.testType,
        slot.sessionSnapshot.engineVersion, slot.sessionSnapshot.scoringVersion)) continue
      const candidate = reasoningConfigSchema.parse(slot.sessionSnapshot.config)
      assertReasoningConfig(candidate, slot.sessionSnapshot.configVersion)
      if (config.phase !== 'G_B' && candidate.phase === 'G_A') return mismatch()
      const required = config.phase === 'G_B' ? 'G_A' : config.phase === 'FULL_SECOND' ? 'FULL_FIRST' : null
      if (required === null || candidate.phase !== required) continue
      if (prior || candidate.band !== config.band || candidate.form !== config.form) return mismatch()
      const seeds = decodeCompositeUnitSeeds(row.seedEnvelope)
      const priorSeed = seeds.seeds[slot.slotKey]
      if (!priorSeed || seeds.attemptId !== row.id || seeds.attemptEpoch !== row.epoch) return mismatch()
      prior = freezeReasoningPlan(materials, { ...scope, seed: priorSeed }, required)
    }
  }
  return { plan: freezeReasoningPlan(materials, scope, config.phase, prior), prior }
}
