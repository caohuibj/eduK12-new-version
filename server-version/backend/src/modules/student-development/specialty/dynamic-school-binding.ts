import type { Prisma } from '@prisma/client'
import { decodeCompositeFinalRaw, decodeCompositeUnitSeeds } from '../../assessment-runtime/composite-final.codec'
import { loadCompositePublicationPlan } from '../../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../../assessment-runtime/public-templates'
import { safeParseTrialEnvelope } from '../../cognitive/v2/trial-envelope'
import { StudentDevelopmentProtocolError } from '../private-bank'
import { readEarlierSchoolVisits, resolveSchoolSelfCase, type SchoolCaseContext } from '../school-case'
import { dynamicTranscript, scoreDynamicTranscript } from './transcripts'
import { assertSpecialtySlot, dynamicConfigSchema, specialtyTaskFromIdentity, type DynamicConfig } from './identity'
import type { SpecialtyBank } from './materials'
import type { InitialVisitEvidence } from './objective-plans'

const mismatch = (): never => { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }
type FinalRow = { raw: string; hash: string }

export async function bindSchoolDynamic(
  tx: Prisma.TransactionClient, context: SchoolCaseContext, config: DynamicConfig, bank: SpecialtyBank,
) {
  const schoolCase = await resolveSchoolSelfCase(tx, context)
  const caseBinding = schoolCase.hash
  if (config.visit === 'INITIAL') return { caseBinding, prior: undefined }

  const previous = await readEarlierSchoolVisits(tx, context, schoolCase)
  let prior: InitialVisitEvidence | undefined
  const templates = publicTemplatesForDatabase(tx)
  for (const attempt of previous) {
    const publication = await loadCompositePublicationPlan(attempt.publicationHash, templates)
    if (publication.compositeId !== attempt.bundleId) return mismatch()
    for (const slot of publication.slots) {
      if (slot.unitType !== 'COGNITIVE' || specialtyTaskFromIdentity(slot.testType,
        slot.sessionSnapshot.engineVersion, slot.sessionSnapshot.scoringVersion) !== 'G04') continue
      const bound = dynamicConfigSchema.parse(slot.sessionSnapshot.config)
      if (bound.visit !== 'INITIAL' || bound.domain !== config.domain) continue
      assertSpecialtySlot(bound, { task: 'G04', configVersion: slot.sessionSnapshot.configVersion, profile: slot.profile })
      if (prior || bound.band !== config.band || bound.form !== config.form) return mismatch()
      const [final] = await tx.$queryRaw<FinalRow[]>`
        SELECT raw_cipher AS raw, raw_hash AS hash
        FROM composite_attempt_finals
        WHERE attempt_id = ${attempt.id} AND attempt_epoch = ${attempt.epoch}
      `
      if (!final) return mismatch()
      const raw = decodeCompositeFinalRaw(final.raw, final.hash)
      const unit = raw.units[slot.slotKey]
      const seeds = decodeCompositeUnitSeeds(attempt.seedEnvelope)
      if (!unit || unit.unitType !== 'COGNITIVE' || unit.itemId !== slot.itemId || unit.trials.length !== 1
        || raw.attemptId !== attempt.id || raw.attemptEpoch !== attempt.epoch || seeds.attemptId !== attempt.id
        || seeds.attemptEpoch !== attempt.epoch || seeds.seeds[slot.slotKey] !== unit.randomSeed) return mismatch()
      const trial = safeParseTrialEnvelope(unit.trials[0])
      if (!trial.success || trial.data.trialIndex !== 0 || trial.data.phase !== 'test') return mismatch()
      const captured = dynamicTranscript.safeParse(trial.data.payload)
      if (!captured.success || captured.data.caseBinding !== caseBinding || captured.data.prior
        || !captured.data.state.guided.some(row => row.completed)) return mismatch()
      const score = scoreDynamicTranscript(bank, bound, unit.randomSeed, captured.data)
      prior = { caseBinding, domain: bound.domain, form: bound.form, band: bound.band,
        completedAtMs: Date.parse(raw.completedAt), initialPlanHash: captured.data.state.planHash,
        initialFinalHash: final.hash, nearAccuracy: score.stages.NEAR.accuracy }
    }
  }
  if (!prior) return mismatch()
  return { caseBinding, prior }
}
