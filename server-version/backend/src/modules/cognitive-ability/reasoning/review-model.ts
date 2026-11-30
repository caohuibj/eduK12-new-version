import { z } from 'zod'
import { canonicalHash } from '../../assessment-runtime/canonical'
import type { ReasoningItem } from './items'
import { reasoningReviewArtifact } from './scoring'

export const reasoningReviewTaskSchema = z.enum(['T01', 'T02', 'T03', 'T04'])
export type ReasoningReviewTask = z.infer<typeof reasoningReviewTaskSchema>
type ReviewableItem = Extract<ReasoningItem, { taskId: ReasoningReviewTask }>
const text = z.string().min(1).max(2400)
const identifier = z.string().min(1).max(160)
export const reviewHash = z.string().regex(/^[a-f0-9]{64}$/)
export const reviewPoint = z.union([z.literal(0), z.literal(1), z.literal(2)])
export const redactionSchema = z.object({
  start: z.number().int().min(0).max(2000), end: z.number().int().min(1).max(2000),
}).strict()
export const ratingArtifactSchema = z.object({
  taskId: reasoningReviewTaskSchema,
  itemId: identifier,
  source: reviewHash,
  sourceRawHash: reviewHash,
  bindingHash: reviewHash,
  rubricVersion: identifier,
  prompt: z.string().min(1).max(1000),
  response: text,
  anchors: z.array(z.string().min(1).max(5500)).min(2).max(3),
}).strict().superRefine((artifact, ctx) => {
  if (artifact.anchors.length !== (artifact.taskId === 'T03' ? 2 : 3)) {
    ctx.addIssue({ code: 'custom', message: 'review rubric length mismatch' })
  }
})
export type RatingArtifact = z.infer<typeof ratingArtifactSchema>
export type ReasoningRating = z.infer<typeof reviewPoint>
export type ReviewPosition = 1 | 2 | 3

export function redactReasoningResponse(response: string, redactions: readonly z.infer<typeof redactionSchema>[]) {
  const ordered = [...redactions].sort((left, right) => left.start - right.start)
  let cursor = 0
  let result = ''
  for (const { start, end } of ordered) {
    if (start < cursor || end <= start || end > response.length) throw new Error('Invalid review redaction')
    // Do not cut a UTF-16 surrogate pair in the response.
    for (const boundary of [start, end]) {
      const preceding = response.charCodeAt(boundary - 1)
      const following = response.charCodeAt(boundary)
      if (preceding >= 0xd800 && preceding <= 0xdbff && following >= 0xdc00 && following <= 0xdfff) {
        throw new Error('Invalid review redaction boundary')
      }
    }
    result += response.slice(cursor, start) + '〔已去标识〕'
    cursor = end
  }
  return result + response.slice(cursor)
}

export function makeRatingArtifact(input: {
  item: ReviewableItem
  response: string
  rawHash: string
  bindingHash: string
  redactions: readonly z.infer<typeof redactionSchema>[]
}) {
  const { item } = input
  const source = reasoningReviewArtifact(item, input.response)
  const response = redactReasoningResponse(source.response, input.redactions)
  const anchors = item.taskId === 'T03'
    ? ['答案没有表达本题的事实。', '答案与以下表述语义等价：' + item.acceptedAnswers.join('、')]
    : item.rubric.anchors
  const artifact = ratingArtifactSchema.parse({
    taskId: item.taskId, itemId: item.itemId, source: source.artifactHash, sourceRawHash: input.rawHash,
    bindingHash: input.bindingHash, rubricVersion: source.rubricVersion, prompt: item.prompt, response, anchors,
  })
  return { artifact, digest: canonicalHash(artifact) }
}

export function reasoningAdjudication(ratings: ReadonlyMap<number, ReasoningRating>) {
  const first = ratings.get(1)
  const second = ratings.get(2)
  const third = ratings.get(3)
  const disputed = first !== undefined && second !== undefined && first !== second
  return { disputed, ready: first !== undefined && second !== undefined && (!disputed || third !== undefined) }
}
