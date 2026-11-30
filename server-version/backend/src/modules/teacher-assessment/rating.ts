import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../assessment-runtime/canonical'

const key = z.string().min(1)
const digest = z.string().regex(/^[0-9a-f]{64}$/)
const sourceKind = z.enum(['NATIVE_RESPONSE', 'EVIDENCE_ARTIFACT'])
const nullReason = z.enum(['NO_RESPONSE', 'TECHNICAL_FAILURE', 'NO_OPPORTUNITY', 'INSUFFICIENT_EVIDENCE'])
const source = z.object({
  sourceKind, sourceRef: key, sourceHash: digest, fields: z.record(key, z.string()),
}).strict()
const dimension = z.object({
  dimensionId: key,
  allowedNullReasons: z.array(nullReason),
  requiredNullReason: nullReason.optional(),
}).strict().refine(d => !d.requiredNullReason || d.allowedNullReasons.includes(d.requiredNullReason))
const work = z.object({
  workRef: key,
  itemId: key,
  scenario: z.enum(['A', 'B', 'C']),
  rubricVersion: z.literal('1.0.0'),
  rubricHash: digest,
  dimensions: z.array(dimension).min(1),
  sources: z.array(source).min(1),
}).strict()
export const teacherRatingSpan = z.object({
  sourceKind, sourceRef: key, fieldId: key,
  start: z.number().int().nonnegative(), end: z.number().int().positive(), quote: key,
}).strict()
export const teacherRatingMark = z.object({
  score: z.number().int().min(0).max(3).nullable(),
  nullReason: nullReason.nullable(),
  evidenceSpans: z.array(teacherRatingSpan),
  comment: z.string().max(2000).optional(),
  absentEvidenceReason: z.string().trim().min(1).max(2000).optional(),
}).strict()
const seat = z.object({
  raterId: z.uuid().transform(id => id.toLowerCase()),
  role: z.enum(['FIRST', 'SECOND', 'ADJUDICATOR']),
  state: z.enum(['DRAFT', 'SUBMITTED']),
  responseSnapshotHash: digest,
  rubricVersion: z.literal('1.0.0'),
  dimensions: z.record(key, teacherRatingMark),
  evidenceSummary: z.string().max(2000).optional(),
}).strict()

export type TeacherRatingSeat = z.infer<typeof seat>
export type TeacherMark = z.infer<typeof teacherRatingMark>

// The caller supplies only sealed, authorized fields and their known observation opportunities.
export function bindTeacherRatingWork(value: unknown) {
  const snapshot = work.parse(value)
  const sourceKeys = snapshot.sources.map(s => JSON.stringify([s.sourceKind, s.sourceRef]))
  const dimensionIds = snapshot.dimensions.map(d => d.dimensionId)
  if (new Set(sourceKeys).size !== sourceKeys.length || new Set(dimensionIds).size !== dimensionIds.length) {
    throw new Error('Duplicate source or dimension in teacher rating work')
  }
  return retainImmutableCanonicalValue({ ...snapshot, responseSnapshotHash: canonicalHash(snapshot) })
}
type Work = ReturnType<typeof bindTeacherRatingWork>

function splitsSurrogate(text: string, at: number) {
  const left = text.charCodeAt(at - 1)
  const right = text.charCodeAt(at)
  return left >= 0xd800 && left <= 0xdbff && right >= 0xdc00 && right <= 0xdfff
}

function validateEvidenceSpan(frozen: Work, evidence: z.infer<typeof teacherRatingSpan>) {
  const source = frozen.sources.find(s => s.sourceKind === evidence.sourceKind && s.sourceRef === evidence.sourceRef)
  if (!source || !Object.prototype.hasOwnProperty.call(source.fields, evidence.fieldId)) {
    throw new Error('Evidence does not belong to this work')
  }
  const text = source.fields[evidence.fieldId]
  if (evidence.start >= evidence.end || evidence.end > text.length ||
      splitsSurrogate(text, evidence.start) || splitsSurrogate(text, evidence.end) ||
      text.slice(evidence.start, evidence.end) !== evidence.quote || !evidence.quote.trim()) {
    throw new Error('Evidence quote does not match the sealed UTF-16 range')
  }
}

function hasSubmittedText(frozen: Work) {
  return frozen.sources.some(source => Object.values(source.fields).some(field => field.trim().length > 0))
}

export function validateTeacherMark(frozen: Work, dimensionId: string, value: unknown) {
  const decision = teacherRatingMark.parse(value)
  const dimension = frozen.dimensions.find(entry => entry.dimensionId === dimensionId)
  if (!dimension) throw new Error('Dimension does not belong to this rubric')
  if (dimension.requiredNullReason && (decision.score !== null || decision.nullReason !== dimension.requiredNullReason)) {
    throw new Error('Dimension is unavailable in the sealed source')
  }
  for (const evidence of decision.evidenceSpans) validateEvidenceSpan(frozen, evidence)
  const hasWork = hasSubmittedText(frozen)

  if (decision.score === null) {
    if (!hasWork && !dimension.requiredNullReason && decision.nullReason !== 'NO_RESPONSE') {
      throw new Error('Empty work requires a no-response disposition')
    }
    if (!decision.nullReason || !dimension.allowedNullReasons.includes(decision.nullReason) || decision.absentEvidenceReason) {
      throw new Error('Missing rating needs a supported source disposition')
    }
  } else if (!hasWork || decision.nullReason || (decision.absentEvidenceReason && decision.score !== 0) ||
      (!decision.evidenceSpans.length && !decision.absentEvidenceReason)) {
    throw new Error('Numeric rating needs submitted work and dimension evidence')
  }
  return decision
}

export function resolveTeacherRatings(frozen: Work, values: readonly unknown[]) {
  const rows = values.map(value => seat.parse(value))
  const byRole = new Map(rows.map(row => [row.role, row]))
  if (rows.length !== byRole.size || new Set(rows.map(row => row.raterId)).size !== rows.length) {
    throw new Error('Rating roles require independent reviewers')
  }
  const ids = frozen.dimensions.map(d => d.dimensionId)
  for (const row of rows) {
    if (row.responseSnapshotHash !== frozen.responseSnapshotHash || row.rubricVersion !== frozen.rubricVersion) {
      throw new Error('Rating belongs to another frozen revision')
    }
    for (const [id, decision] of Object.entries(row.dimensions)) validateTeacherMark(frozen, id, decision)
    if (row.state === 'DRAFT') continue
    if (ids.some(id => !Object.prototype.hasOwnProperty.call(row.dimensions, id))) {
      throw new Error('Incomplete submitted rubric')
    }
    if (frozen.scenario === 'A') {
      const summaryLength = Array.from(row.evidenceSummary?.trim() ?? '').length
      if (summaryLength < 15 || summaryLength > 300) throw new Error('Scenario A requires a 15–300 character evidence summary')
    }
    if (frozen.scenario === 'C' && ids.some(id => !row.dimensions[id].comment?.trim())) {
      throw new Error('Scenario C requires a brief reason for each dimension')
    }
    if (row.role === 'ADJUDICATOR' && ids.some(id => !row.dimensions[id].comment?.trim())) {
      throw new Error('Adjudicator must explain each final decision')
    }
  }

  const first = byRole.get('FIRST')
  const second = byRole.get('SECOND')
  const third = byRole.get('ADJUDICATOR')
  const pending = {
    state: 'RATING_PENDING' as const,
    final: null, finalDecisions: null, earned: null, observedMax: null, targetMax: 3 * ids.length,
    meanAbsoluteDifference: null, maxAbsoluteDifference: null, adjudicationRequired: false, adjudicated: false,
  }
  if (first?.state !== 'SUBMITTED' || second?.state !== 'SUBMITTED') {
    if (third) throw new Error('Adjudication requires both independent submissions')
    return { ...pending, reason: 'INCOMPLETE_RATING' }
  }

  const pairs = ids.map(id => ({ left: first.dimensions[id], right: second.dimensions[id] }))
  if (pairs.some(({ left, right }) => left.score === null && right.score === null && left.nullReason !== right.nullReason)) {
    if (third) throw new Error('Source dispositions require technical review')
    return { ...pending, reason: 'TECHNICAL_REVIEW' }
  }
  const differences = pairs.flatMap(({ left, right }) =>
    left.score !== null && right.score !== null ? [Math.abs(left.score - right.score)] : [])
  const missingnessDisagreement = pairs.some(({ left, right }) => (left.score === null) !== (right.score === null))
  // In A, reviewers can agree that they lacked evidence for an otherwise available dimension.
  // The common omission still needs review, unless the sealed source already establishes the disposition.
  const missingInA = frozen.scenario === 'A' && hasSubmittedText(frozen) && pairs.some(({ left, right }, index) =>
    left.score === null && right.score === null && !frozen.dimensions[index].requiredNullReason)
  if (!differences.length && ((!missingnessDisagreement && !missingInA) || frozen.scenario === 'C')) {
    if (third) throw new Error('No jointly ratable evidence')
    return { ...pending, reason: 'INSUFFICIENT_RATING' }
  }

  const max = differences.length ? Math.max(...differences) : null
  const mean = differences.length ? differences.reduce((sum, n) => sum + n, 0) / differences.length : null
  let cause: string | null = null
  if (missingnessDisagreement) cause = 'RATER_MISSINGNESS_DISAGREEMENT'
  else if (missingInA) cause = 'MISSING_DIMENSION_REVIEW'
  else if (max !== null && max >= 2) cause = 'DIMENSION_DIFFERENCE_GE_2'
  else if (mean !== null && mean >= 0.75) cause = 'MEAN_ABSOLUTE_DIFFERENCE_GE_0_75'

  const measured = { ...pending, meanAbsoluteDifference: mean, maxAbsoluteDifference: max,
    adjudicationRequired: cause !== null, reason: cause }
  if (cause && third?.state !== 'SUBMITTED') return { ...measured, state: 'ADJUDICATION_PENDING' as const }
  if (!cause && third) throw new Error('No adjudication was required')

  if (third && pairs.some(({ left, right }, index) =>
    left.score !== null && right.score !== null && third.dimensions[ids[index]].score === null)) {
    throw new Error('Adjudicator must score every jointly ratable dimension')
  }
  const finalDecisions = ids.map((dimensionId, index) => {
    const { left, right } = pairs[index]
    const score = third ? third.dimensions[dimensionId].score :
      left.score !== null && right.score !== null ? (left.score + right.score) / 2 : null
    return { dimensionId, score, nullReason: score === null ? (third ?? first).dimensions[dimensionId].nullReason : null }
  })
  const final = finalDecisions.map(d => d.score)
  const observed = final.filter((score): score is number => score !== null)
  if (!observed.length) return { ...measured, reason: 'INSUFFICIENT_RATING', adjudicated: Boolean(third) }
  if (third && frozen.scenario === 'A' && finalDecisions.some((d,i) => d.score === null && !frozen.dimensions[i].requiredNullReason)) {
    throw new Error('Adjudicator must decide every available dimension in scenario A')
  }
  return {
    ...measured, state: 'FINAL' as const, final, finalDecisions,
    earned: observed.reduce((sum, n) => sum + n, 0),
    observedMax: 3 * observed.length,
    ratedDimensions: observed.length, assignedDimensions: ids.length,
    complete: observed.length === ids.length, adjudicated: Boolean(third),
  }
}
