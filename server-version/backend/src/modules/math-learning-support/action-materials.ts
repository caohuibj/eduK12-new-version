import { z } from 'zod'
import { bandSchema } from './catalog'
import { MathSupportEpisodeError } from './episode.service'
import source from './materials/support_actions.json'

const actionKey = z.string().regex(/^math_[a-z0-9_]+$/)
const uuid = z.string().guid()
export const ownerRoleSchema = z.enum(['STUDENT', 'PARENT', 'TEACHER'])
export type MathSupportActionOwnerRole = z.infer<typeof ownerRoleSchema>
const audienceRoles: Record<string, readonly MathSupportActionOwnerRole[]> = {
  家长: ['PARENT'], 教师: ['TEACHER'], 家长或教师: ['PARENT', 'TEACHER'],
  学生与支持成人: ['STUDENT', 'PARENT', 'TEACHER'],
}

export const activeActionStatuses = ['PROPOSED', 'ACCEPTED', 'IN_PROGRESS']
export const createMathSupportActionSchema = z.object({
  actionKey, evidenceRefs: z.array(z.string().regex(/^[a-f0-9-]{36}:[1-9]\d*$/)).max(50),
  ownerRole: ownerRoleSchema, ownerId: uuid.optional(), reviewerId: uuid.optional(),
  dueAt: z.iso.datetime({ offset: true }),
}).strict().refine(value => new Set(value.evidenceRefs).size === value.evidenceRefs.length)

const actionStatus = z.enum(['ACCEPTED', 'IN_PROGRESS', 'REVIEWED', 'DECLINED', 'CANCELLED'])
const actionRevision = z.number().int().positive().max(2_147_483_647)
export const updateMathSupportActionSchema = z.union([
  z.object({ status: actionStatus, revision: actionRevision }).strict(),
  z.object({ revision: actionRevision, actionKey: actionKey.optional(), dueAt: z.iso.datetime({ offset: true }).optional(),
    ownerRole: ownerRoleSchema.optional(), ownerId: uuid.optional(), reviewerId: uuid.nullish() }).strict()
    .refine(value => value.actionKey !== undefined || value.dueAt !== undefined
      || value.ownerRole !== undefined || value.ownerId !== undefined || value.reviewerId !== undefined),
])
export const mathSupportFollowupSchema = z.object({
  doneCount: z.number().int().min(0).max(100), whatHelped: z.string().trim().max(300),
  whatWasHard: z.string().trim().max(300), nextChoice: z.enum(['continue', 'change', 'stop']),
}).strict()
export const maximumMathSupportActions = source.maxActivePerEpisode

const cards = new Map(source.actions.map(card => [card.action_id, card]))
export function readMathSupportActionCard(key: string, band: string, version?: string) {
  const card = cards.get(key)
  if (!card || (version && card.version !== version))
    throw new MathSupportEpisodeError(422, 'MATH_SUPPORT_ACTION_CARD_UNAVAILABLE')
  return {
    key, version: card.version, title: card.title, purpose: card.purpose, audience: card.audience,
    materials: card.materials, adultScript: card.adult_script, steps: card.steps, frequency: card.frequency,
    estimatedDuration: card.estimated_duration, evidenceToRecord: card.evidence_to_record,
    suggestedReviewDays: card.review_after_days, followupQuestions: card.followup_questions, stopOrAdjust: card.stop_or_adjust,
    ageAdaptation: card.age_adaptations[bandSchema.parse(band)], ownerRoles: audienceRoles[card.audience],
  }
}
