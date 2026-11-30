import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import { cognitiveAbilityTaskIds } from '../contract/manifest'

export const cognitiveAbilityItemStatuses = [
  'VALID', 'SKIPPED', 'NOT_PRESENTED', 'INVALID_TECH', 'WITHDRAWN', 'PENDING_RATING', 'INVALID_PROTOCOL',
] as const

const hash = z.string().regex(/^[0-9a-f]{64}$/)
const identity = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/)
const count = z.number().int().nonnegative()
const milliseconds = z.number().finite().nonnegative()
const points = z.number().finite().nonnegative()
const qualityFlags = z.array(z.enum([
  'EXPOSURE_INTERRUPTED', 'DUPLICATE_RESPONSE', 'INTEGRITY_FAILURE', 'INSTRUCTION_NOT_MET',
  'EARLY_RESPONSE', 'LATE_RESPONSE', 'POSSIBLE_LOW_ENGAGEMENT', 'DEVICE_LIMITATION',
])).max(8)

export const cognitiveAbilityTrialFactSchema = z.object({
  itemId: identity,
  familyId: identity,
  ruleFamily: z.enum(['F01', 'F02', 'F03', 'F04', 'F05', 'F06', 'F07', 'F08']).optional(),
  sequenceIndex: count,
  phase: z.enum(['formal', 'immediate', 'delayed', 'recognition']),
  stimulusHash: hash,
  presentedAtMonotonic: milliseconds.nullable(),
  exposureMs: milliseconds.nullable(),
  responseMs: milliseconds.nullable(),
  itemStatus: z.enum(cognitiveAbilityItemStatuses),
  validityReason: z.enum([
    'PARTICIPANT_SKIPPED', 'NOT_REACHED', 'DEVICE_INTERRUPTED', 'PARTICIPANT_WITHDREW',
    'RATING_PENDING', 'PROTOCOL_DEVIATION',
  ]).nullable(),
  rawPoints: points.nullable(),
  maxPoints: points.positive(),
  qualityFlags,
}).strict().superRefine((trial, ctx) => {
  if (trial.itemStatus === 'VALID' && (trial.rawPoints === null || trial.rawPoints > trial.maxPoints
    || trial.validityReason !== null)) {
    ctx.addIssue({ code: 'custom', message: 'INVALID_VALID_TRIAL' })
  }
  if (trial.itemStatus !== 'VALID' && (trial.rawPoints !== null || trial.validityReason === null)) {
    ctx.addIssue({ code: 'custom', message: 'UNSCORED_TRIAL_REQUIRES_NULL_POINTS_AND_REASON' })
  }
  if (trial.itemStatus === 'NOT_PRESENTED' && (trial.presentedAtMonotonic !== null
    || trial.responseMs !== null || trial.exposureMs !== null)) {
    ctx.addIssue({ code: 'custom', message: 'UNPRESENTED_TRIAL_HAS_TIMING' })
  }
})

const taskFactsSchema = z.object({
  schemaVersion: z.literal(1),
  taskId: z.enum(cognitiveAbilityTaskIds),
  attemptId: identity,
  bindingHash: hash,
  sourceResultHash: hash,
  metricDirection: z.literal('higher'),
  unit: z.enum(['points', 'correct_trials', 'correct_in_active_interval']),
  activeDurationMs: milliseconds.positive().nullable(),
  sequenceMode: z.literal('AUTHORIZED_SUBSET').optional(),
  trials: z.array(cognitiveAbilityTrialFactSchema).min(1).max(1000),
}).strict().superRefine((record, ctx) => {
  const keys = record.trials.map(trial => JSON.stringify([trial.phase, trial.itemId]))
  const sparse = record.sequenceMode === 'AUTHORIZED_SUBSET'
  const invalidOrder = sparse
    ? record.taskId !== 'R01' || record.unit !== 'correct_trials'
      || record.trials.some((trial, index) => trial.phase !== 'formal'
        || (index > 0 && trial.sequenceIndex <= record.trials[index - 1].sequenceIndex))
    : record.trials.some((trial, index) => trial.sequenceIndex !== index)
  if (new Set(keys).size !== keys.length || invalidOrder) {
    ctx.addIssue({ code: 'custom', message: 'FORM_TRIAL_ORDER_MISMATCH' })
  }
  if (record.unit !== 'correct_in_active_interval' && record.activeDurationMs !== null) {
    ctx.addIssue({ code: 'custom', message: 'UNEXPECTED_ACTIVE_INTERVAL' })
  }
})
const sealedFactsSchema = z.object({ facts: taskFactsSchema, factsHash: hash }).strict()
export type CognitiveAbilityTaskFacts = z.infer<typeof sealedFactsSchema>
export type CognitiveAbilityTrialFact = z.infer<typeof cognitiveAbilityTrialFactSchema>

export function freezeCognitiveAbilityTaskFacts(input: Omit<z.input<typeof taskFactsSchema>, 'schemaVersion'>) {
  const facts = taskFactsSchema.parse({ ...input, schemaVersion: 1 })
  return retainImmutableCanonicalValue({ facts, factsHash: canonicalHash(facts) })
}

export function readCognitiveAbilityTaskFacts(input: unknown): CognitiveAbilityTaskFacts {
  const record = sealedFactsSchema.parse(input)
  if (canonicalHash(record.facts) !== record.factsHash) throw new Error('TASK_FACTS_HASH_MISMATCH')
  return record
}

const reviewSchema = z.object({
  schemaVersion: z.literal(1),
  originalFactsHash: hash,
  reviewedResultHash: hash,
  ratings: z.array(z.object({ sequenceIndex: count, points }).strict()).min(1).max(1000),
}).strict()

/** Input comes from the existing authorized, blind-review reader. A revision is
 * derived for rendering and keeps the original FINAL evidence unchanged. */
export function applyCognitiveAbilityRatings(raw: unknown, verifiedReview: unknown): CognitiveAbilityTaskFacts {
  const source = readCognitiveAbilityTaskFacts(raw)
  const review = reviewSchema.parse(verifiedReview)
  if (review.originalFactsHash !== source.factsHash) throw new Error('RATING_SOURCE_MISMATCH')
  const ratings = new Map(review.ratings.map(rating => [rating.sequenceIndex, rating.points]))
  if (ratings.size !== review.ratings.length) throw new Error('DUPLICATE_RATING')
  const trials = source.facts.trials.map(trial => {
    const rawPoints = ratings.get(trial.sequenceIndex)
    if (rawPoints === undefined) return trial
    if (trial.itemStatus !== 'PENDING_RATING' || rawPoints > trial.maxPoints
      || trial.presentedAtMonotonic === null) throw new Error('RATING_ITEM_MISMATCH')
    ratings.delete(trial.sequenceIndex)
    return { ...trial, itemStatus: 'VALID' as const, rawPoints, validityReason: null }
  })
  if (ratings.size) throw new Error('RATING_ITEM_MISMATCH')
  return freezeCognitiveAbilityTaskFacts({ ...source.facts, sourceResultHash: review.reviewedResultHash, trials })
}
