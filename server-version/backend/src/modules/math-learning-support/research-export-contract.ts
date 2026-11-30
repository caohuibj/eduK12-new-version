import { z } from 'zod'

const guid = z.string().guid()
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const slotKey = z.string().min(1).max(150).regex(/^[a-zA-Z0-9_.-]+$/)

export const mathSupportResearchProfileSchema = z.enum(['AUTHORIZED_SCORES', 'AUTHORIZED_RAW'])
export type MathSupportResearchProfile = z.output<typeof mathSupportResearchProfileSchema>

export const mathSupportResearchSourceSchema = z.object({
  attemptId: guid,
  epoch: z.number().int().positive().max(2_147_483_647),
  slotKey,
  definitionHash: digest,
  factsHash: digest,
}).strict()
export type MathSupportResearchSource = z.output<typeof mathSupportResearchSourceSchema>

export function mathSupportResearchSourceKey(source: MathSupportResearchSource) {
  return [source.attemptId, source.epoch, source.slotKey].join(':')
}

export const mathSupportResearchGrantSchema = z.object({
  grantId: guid,
  approvalReference: z.string().trim().min(1).max(200),
  schoolId: guid,
  episodeId: guid,
  holderId: guid,
  surveyProjectId: guid,
  projectOwnerId: guid,
  profile: mathSupportResearchProfileSchema,
  expiresAt: z.iso.datetime(),
  sources: z.array(mathSupportResearchSourceSchema).min(1).max(50),
}).strict().refine(grant => new Set(grant.sources.map(mathSupportResearchSourceKey)).size === grant.sources.length)
export type MathSupportResearchGrant = z.output<typeof mathSupportResearchGrantSchema>

export const mathSupportResearchConsentSchema = z.object({
  grantId: guid,
  sourceScope: z.string().min(1).max(200),
  profile: mathSupportResearchProfileSchema,
  disclosureHash: digest,
  permission: z.enum(['RESPONDENT', 'STUDENT', 'GUARDIAN']),
  allowed: z.boolean(),
}).strict()
