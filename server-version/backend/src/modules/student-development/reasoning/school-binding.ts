import type { Prisma } from '@prisma/client'
import { decodeCompositeUnitSeeds } from '../../assessment-runtime/composite-final.codec'
import { loadCompositePublicationPlan } from '../../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../../assessment-runtime/public-templates'
import { StudentDevelopmentProtocolError } from '../private-bank'
import { readEarlierSchoolVisits, resolveSchoolSelfCase, type SchoolCaseContext } from '../school-case'
import { reasoningConfigSchema, reasoningConfigVersion, reasoningTaskFromIdentity, type ReasoningConfig } from './identity'
import type { ReasoningBank, ReasoningTask } from './materials'
import { freezeReasoningPlan, type ReasoningPlan } from './protocol'

import { assertReasoningConfig } from './binding'

function mismatch(): never { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }

export async function bindSchoolReasoningPlan(tx: Prisma.TransactionClient, input: SchoolCaseContext & {
  task: ReasoningTask
  config: ReasoningConfig
  seed: string
  materials: ReasoningBank
}) {
  const { task, config, seed, materials } = input
  const schoolCase = await resolveSchoolSelfCase(tx, input)
  const scope = { task, band: config.band, form: config.form, seed, caseBinding: schoolCase.hash }
  if (config.phase === 'G_A') return { plan: freezeReasoningPlan(materials, scope, config.phase) }
  const previous = await readEarlierSchoolVisits(tx, input, schoolCase)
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
