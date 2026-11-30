import { describe, expect, it, vi } from 'vitest'
import type { Prisma } from '@prisma/client'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { decryptCompactField } from '../../modules/assessment-runtime/compact-field-codec'
import { validateReasoningItem, type ReasoningItem } from '../../modules/cognitive-ability/reasoning/items'
import { makeRatingArtifact, redactReasoningResponse } from '../../modules/cognitive-ability/reasoning/review-model'
import { reasoningReviewArtifact } from '../../modules/cognitive-ability/reasoning/scoring'
import type { ControlledReasoningMaterial } from '../../modules/cognitive-ability/reasoning/material'
import {
  assignReasoningReview, deriveReasoningReviewOutcome, listReasoningReviewCandidates, listReasoningReviewQueue,
  readReasoningReview, readReasoningReviewOutcome, submitReasoningRating,
} from '../../modules/cognitive-ability/reasoning/review.service'
import { authorizeReasoningReviewSlot, denyReview, loadReasoningReviewFinal, readReasoningFinalAnchor } from '../../modules/cognitive-ability/reasoning/review-source'
import { resolveEducationProductMemberScope } from '../../modules/organization/educationProductAccess'

vi.mock('../../modules/cognitive-ability/reasoning/review-source', async importOriginal => ({
  ...await importOriginal<typeof import('../../modules/cognitive-ability/reasoning/review-source')>(),
  loadReasoningReviewFinal: vi.fn(),
  readReasoningFinalAnchor: vi.fn(),
  authorizeReasoningReviewSlot: vi.fn(),
}))

vi.mock('../../modules/organization/educationProductAccess', async importOriginal => ({
  ...await importOriginal<typeof import('../../modules/organization/educationProductAccess')>(),
  resolveEducationProductMemberScope: vi.fn(async input => {
    if (input.organizationId !== 'school-a') return null
    if (input.actorUserId === 'manager' && !input.requiredCapability) return { productAdmin: true }
    return ['one', 'two', 'three', 'examiner', 'intruder'].includes(input.actorUserId) ? { productAdmin: false } : null
  }),
}))

const h = (value: string) => canonicalHash(value)
const scope = { organizationId: 'school-a', attemptId: 'fixture-attempt', slotKey: 'reasoning-slot' }
const response = '小甲说两个办法都能帮助组织信息。'
const rubric = { rubricVersion: '1.0.0', anchors: ['错误', '具体相似', '抽象共同点'] }
const verbalItem = validateReasoningItem({
  itemId: 'fixture-item', taskId: 'T01', prompt: '两个办法有哪些共同点？', category: 'function', rubric,
}) as Extract<ReasoningItem, { taskId: 'T01' }>
const factItem = validateReasoningItem({
  itemId: 'fixture-item', taskId: 'T03', prompt: '测量温度通常用什么仪器？', category: 'tools-culture',
  rubricVersion: '1.0.0', acceptedAnswers: ['温度计'],
}) as Extract<ReasoningItem, { taskId: 'T03' }>
const anchor = {
  epoch: 1, publicationHash: h('publication'), seedEnvelope: 'fixture', bundleId: 'bundle',
  rawHash: h('immutable final'), rawCipher: 'fixture', studentId: 'student', examinerId: 'examiner', consentVersion: 'synthetic-consent',
  consentId: 'observer-consent', assignmentId: 'fixture-assignment', executionId: 'fixture-execution',
}
const bindingHash = h('binding')

function makeSource(item: typeof verbalItem | typeof factItem, text: string) {
  const bound = reasoningReviewArtifact(item, text)
  const material = {
    config: { materialSha256: h('material'), formSha256: h('form'), plannedCount: 1,
      report: { referenceMode: 'none', reportVersion: '1.0.0' } },
    bank: { bankHash: h('bank'), entries: [{ templateId: 'fixture', item, approvedAges: ['A1'], use: 'FORMAL' }] },
    formalItemIds: [item.itemId], practiceItemIds: [], assets: {},
  } satisfies ControlledReasoningMaterial
  const transcript = {
    kind: 'COGNITIVE_ABILITY_REASONING_V1', bindingHash, state: {
      formHash: h('form'), phase: 'finished', startsAt: 100, lastAt: 200, presentedAt: null,
      position: 1, practiceRound: 0, passed: 2, endReason: 'COMPLETED',
      observations: [{ presentedAt: 100, answeredAt: 200, observation: { status: 'ANSWER', itemId: item.itemId, answer: text, repeated: false } }],
    },
  }
  vi.mocked(loadReasoningReviewFinal).mockResolvedValue({
    anchor, binding: { bindingHash }, task: item.taskId, material, transcript, candidates: [{ item, ...bound }],
  } as Awaited<ReturnType<typeof loadReasoningReviewFinal>>)
  vi.mocked(readReasoningFinalAnchor).mockResolvedValue(anchor)
  vi.mocked(authorizeReasoningReviewSlot).mockResolvedValue(
    { binding: { bindingHash } } as Awaited<ReturnType<typeof authorizeReasoningReviewSlot>>,
  )
  return bound
}

type Review = { id: string; first: string; second: string | null; third: string | null; [key: string]: unknown }
type Rating = { reviewId: string; position: number; actor: string; digest: string; cipher: string }

function fixture() {
  const reviews = new Map<string, Review>()
  const ratings: Rating[] = []
  const queryRaw = vi.fn(async (sql: TemplateStringsArray, ...values: unknown[]) => {
    const form = sql.join(' ')
    if (form.includes('INSERT INTO cognitive_ability_reasoning_reviews')) {
      const [id, organizationId, attemptId, epoch, slotKey, itemId, taskId, rawHash, boundHash, artifactDigest, artifactCipher, rubricVersion,
        first, second, third, assignedBy] = values
      if (reviews.size) return []
      const row = { id, organizationId, attemptId, epoch, slotKey, itemId, taskId, rawHash, bindingHash: boundHash,
        artifactDigest, artifactCipher, rubricVersion, first, second, third, assignedBy } as Review
      reviews.set(row.id, row)
      return [{ id }]
    }
    if (form.includes('FROM cognitive_ability_reasoning_ratings WHERE review_id')) return ratings
    if (form.includes('SELECT item_id AS')) return [...reviews.values()]
    if (form.includes('WHERE r.id') && form.includes('IN (r.first_rater_id')) {
      const [, id, actor] = values
      const row = reviews.get(String(id))
      return row && [row.first, row.second, row.third].includes(String(actor)) ? [row] : []
    }
    if (form.includes('FROM cognitive_ability_reasoning_reviews')) return [...reviews.values()]
    throw new Error('Unrecognized test query ' + form)
  })
  const executeRaw = vi.fn(async (_query: TemplateStringsArray, ...values: unknown[]) => {
    const [reviewId, position, actor, digest, cipher] = values
    ratings.push({ reviewId, position, actor, digest, cipher } as Rating)
    return 1
  })
  const tx = { $queryRaw: queryRaw, $executeRaw: executeRaw, user: { findFirst: vi.fn(async () => ({ id: 'qualified' })) } }
  return { tx: tx as unknown as Prisma.TransactionClient, ratings, reviews, executeRaw }
}

describe('school ECAB independent rating lifecycle', () => {
  it('redacts selections at exact UTF-16 offsets without altering unrelated answer text', () => {
    expect(redactReasoningResponse('同学🧑说出共同点', [{ start: 2, end: 4 }])).toBe('同学〔已去标识〕说出共同点')
    expect(() => redactReasoningResponse('同学🧑说出共同点', [{ start: 3, end: 4 }])).toThrow('boundary')
    expect(() => redactReasoningResponse(response, [{ start: 0, end: 2 }, { start: 1, end: 3 }])).toThrow()
  })

  it('freezes blind redaction, rejects conflicts and exposes no other reviewers or points', async () => {
    vi.stubEnv('DATA_ENCRYPTION_KEY', 'a'.repeat(64))
    try {
      const { tx, ratings, reviews, executeRaw } = fixture()
      const { artifactHash } = makeSource(verbalItem, response)
      const input = { ...scope, itemId: verbalItem.itemId, sourceArtifactHash: artifactHash,
        raters: ['one', 'two', 'three'], deidentified: true as const, redactions: [{ start: 0, end: 2 }] }
      await expect(listReasoningReviewCandidates(tx, 'one', scope)).rejects.toMatchObject({ code: 'REASONING_REVIEW_DENIED' })
      await expect(assignReasoningReview(tx, 'manager', { ...input, organizationId: 'school-b' })).rejects.toMatchObject({ code: 'REASONING_REVIEW_DENIED' })
      await expect(assignReasoningReview(tx, 'manager', { ...input, raters: ['one', 'examiner', 'three'] })).rejects.toMatchObject({ code: 'REASONING_REVIEW_CONFLICT' })
      await expect(assignReasoningReview(tx, 'manager', { ...input, raters: ['one', 'one', 'three'] })).rejects.toMatchObject({ code: 'REASONING_REVIEW_CONFLICT' })
      const candidates = await listReasoningReviewCandidates(tx, 'manager', scope)
      expect(candidates).toEqual([{ itemId: verbalItem.itemId, taskId: 'T01', assigned: false }])
      const { reviewId } = await assignReasoningReview(tx, 'manager', input)
      const withdrawnConsent = () => vi.mocked(authorizeReasoningReviewSlot).mockImplementationOnce(async () => denyReview())
      withdrawnConsent()
      await expect(listReasoningReviewQueue(tx, 'one', scope.organizationId, 1)).resolves.toMatchObject({ reviews: [] })
      withdrawnConsent()
      await expect(readReasoningReview(tx, 'one', reviewId)).rejects.toMatchObject({ code: 'REASONING_REVIEW_DENIED' })
      withdrawnConsent()
      await expect(submitReasoningRating(tx, 'one', reviewId, {
        artifactDigest: h('irrelevant-artifact'), rubricVersion: rubric.rubricVersion, points: 2,
      })).rejects.toMatchObject({ code: 'REASONING_REVIEW_DENIED' })
      await expect(assignReasoningReview(tx, 'manager', input)).resolves.toEqual({ reviewId, replayed: true })
      await expect(assignReasoningReview(tx, 'manager', { ...input, redactions: [] })).rejects.toMatchObject({ code: 'REASONING_REVIEW_CONFLICT' })
      const encrypted = reviews.get(reviewId)!.artifactCipher as string
      expect(encrypted).not.toContain(response)
      expect(decryptCompactField(encrypted, 24 * 1024)).toMatchObject({ response: '〔已去标识〕说两个办法都能帮助组织信息。' })
      await expect(readReasoningReview(tx, 'intruder', reviewId)).rejects.toMatchObject({ code: 'REASONING_REVIEW_DENIED' })
      await expect(readReasoningReview(tx, 'three', reviewId)).rejects.toMatchObject({ code: 'REASONING_REVIEW_INACTIVE' })
      const first = await readReasoningReview(tx, 'one', reviewId)
      expect(readReasoningFinalAnchor).toHaveBeenLastCalledWith(tx, expect.objectContaining({ attemptId: scope.attemptId }),
        { raw: false, lock: true })
      vi.mocked(readReasoningFinalAnchor).mockImplementationOnce(async () => {
        // Assignment authority was checked first, then the membership changed while obtaining the consent lock.
        vi.mocked(resolveEducationProductMemberScope).mockResolvedValueOnce(null)
        return anchor
      })
      await expect(readReasoningReview(tx, 'one', reviewId)).rejects.toMatchObject({ code: 'REASONING_REVIEW_DENIED' })
      expect(first).toEqual({
        id: reviewId, taskId: 'T01', kind: 'RATING', submitted: false, artifactDigest: expect.any(String),
        anchors: rubric.anchors, rubricVersion: rubric.rubricVersion, prompt: verbalItem.prompt,
        response: '〔已去标识〕说两个办法都能帮助组织信息。',
      })
      const rated = (actor: string, points: 0 | 1 | 2) => submitReasoningRating(tx, actor, reviewId, {
        points, rubricVersion: first.rubricVersion, artifactDigest: first.artifactDigest,
      })
      await expect(submitReasoningRating(tx, 'one', reviewId, {
        points: 0, rubricVersion: '2.0.0', artifactDigest: first.artifactDigest,
      })).rejects.toMatchObject({ code: 'REASONING_REVIEW_CONFLICT' })
      await expect(rated('one', 2)).resolves.toMatchObject({ accepted: true, replayed: false })
      await expect(rated('one', 2)).resolves.toMatchObject({ accepted: true, replayed: true })
      await expect(rated('one', 1)).rejects.toMatchObject({ code: 'REASONING_REVIEW_CONFLICT' })
      const second = await readReasoningReview(tx, 'two', reviewId)
      expect(second).toEqual(first)
      await expect(rated('two', 1)).resolves.toMatchObject({ accepted: true, replayed: false })
      await expect(readReasoningReviewOutcome(tx, 'manager', scope)).resolves.toMatchObject({ status: 'PENDING_REVIEW', numerator: null })
      const third = await readReasoningReview(tx, 'three', reviewId)
      expect(third).toEqual({ ...first, kind: 'ADJUDICATION' })
      await expect(listReasoningReviewQueue(tx, 'three', 'school-a', 1)).resolves.toMatchObject({ reviews: [{ id: reviewId, kind: 'ADJUDICATION' }] })
      await expect(rated('three', 2)).resolves.toMatchObject({ accepted: true, replayed: false })
      expect(executeRaw).toHaveBeenCalledTimes(3)
      const outcome = await readReasoningReviewOutcome(tx, 'manager', scope)
      expect(outcome).toMatchObject({ status: 'VALID', numerator: 2, denominator: 2, sourceRawHash: anchor.rawHash, scaled: null })
      expect(await deriveReasoningReviewOutcome(tx, scope)).toEqual(outcome)
      expect(outcome).not.toHaveProperty('raters')
      ratings[0].digest = h('changed')
      await expect(deriveReasoningReviewOutcome(tx, scope)).rejects.toMatchObject({ code: 'REASONING_REVIEW_CONFLICT' })
      vi.mocked(readReasoningFinalAnchor).mockResolvedValueOnce({ ...anchor, rawHash: h('another FINAL') })
      await expect(readReasoningReview(tx, 'one', reviewId)).rejects.toMatchObject({ code: 'REASONING_REVIEW_CONFLICT' })
    } finally { vi.unstubAllEnvs() }
  })

  it('uses one qualified reviewer and binary points for a fact synonym', async () => {
    vi.stubEnv('DATA_ENCRYPTION_KEY', 'a'.repeat(64))
    try {
      const { tx } = fixture()
      const text = '气温计'
      const material = makeSource(factItem, text)
      const { reviewId } = await assignReasoningReview(tx, 'manager', {
        ...scope, itemId: factItem.itemId, sourceArtifactHash: material.artifactHash,
        raters: ['one'], deidentified: true, redactions: [],
      })
      const view = await readReasoningReview(tx, 'one', reviewId)
      expect(view.anchors).toHaveLength(2)
      expect(view.anchors[1]).toContain('温度计')
      await expect(submitReasoningRating(tx, 'one', reviewId, {
        points: 2, artifactDigest: view.artifactDigest, rubricVersion: view.rubricVersion,
      })).rejects.toMatchObject({ code: 'REASONING_REVIEW_CONFLICT' })
      await submitReasoningRating(tx, 'one', reviewId, {
        points: 1, artifactDigest: view.artifactDigest, rubricVersion: view.rubricVersion,
      })
      await expect(deriveReasoningReviewOutcome(tx, scope)).resolves.toMatchObject({ status: 'VALID', numerator: 1, denominator: 1 })
      expect(makeRatingArtifact({ item: factItem, response: text, rawHash: anchor.rawHash, bindingHash, redactions: [] }).digest)
        .toBe(view.artifactDigest)
    } finally { vi.unstubAllEnvs() }
  })
})
