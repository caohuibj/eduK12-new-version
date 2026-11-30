import { z } from 'zod'
import { bandSchema, formSchema, roleSchema } from './catalog'

import { mathSupportResearchProfileSchema } from './research-export-contract'

const uuid = z.string().guid()
const digest = z.string().regex(/^[a-f0-9]{64}$/)
export const mathSupportExportRequestSchema = z.object({
  profile: z.enum(['STATUS_ONLY', 'AUTHORIZED_SCORES', 'AUTHORIZED_RAW']),
  sourceScope: z.array(z.string().min(1).max(200)).max(50),
  projectId: uuid.optional(), grantId: uuid.optional(),
}).strict().refine(value => (value.profile === 'STATUS_ONLY' ? value.projectId === undefined && value.grantId === undefined : value.sourceScope.length > 0)
  && new Set(value.sourceScope).size === value.sourceScope.length)

const statusItem = z.object({
  role: roleSchema, status: z.string().min(1),
  coverage: z.array(z.object({
    slotKey: z.string().min(1), toolId: z.string().min(1), materialBand: bandSchema,
    status: z.enum(['READY', 'NOT_ADMINISTERED', 'SOURCE_ADMISSION_PENDING']),
  }).strict()),
}).strict()
const statusEntries = z.array(statusItem).max(5)
const exportIdentity = {
  schemaVersion: z.literal(1),
  schoolId: uuid, episodeId: uuid, actorId: uuid, revision: z.number().int().positive(),
  snapshotHash: digest.nullable(), createdAt: z.iso.datetime(),
  status: z.string(), band: bandSchema, form: formSchema, kitVersion: z.string().min(1),
}
export const mathSupportStatusExportOptionsSchema = z.object({
  ...exportIdentity, profile: z.literal('STATUS_ONLY'),
  sourceScope: z.array(roleSchema).max(4),
  assignments: statusEntries,
  actions: z.array(z.object({ status: z.string().min(1), ownerRole: z.string().min(1), revision: z.number().int().positive() }).strict()),
}).strict()
export type MathSupportStatusExportOptions = z.output<typeof mathSupportStatusExportOptionsSchema>

export const mathSupportResearchExportOptionsSchema = z.object({
  ...exportIdentity, profile: mathSupportResearchProfileSchema,
  projectId: uuid, grantId: uuid, grantHash: digest, consentScopeHash: digest, snapshotHash: digest,
  sourceScope: z.array(z.string().min(1).max(200)).min(1).max(50),
}).strict()
export type MathSupportResearchExportOptions = z.output<typeof mathSupportResearchExportOptionsSchema>

export const mathSupportExportOptionsSchema = z.union([mathSupportStatusExportOptionsSchema, mathSupportResearchExportOptionsSchema])
export type MathSupportExportOptions = z.output<typeof mathSupportExportOptionsSchema>

export const mathSupportExportProvenanceSchema = z.object({
  version: z.literal(1), resourceType: z.literal('MATH_SUPPORT'), generation: uuid,
  creatorRole: z.enum(['ADMIN', 'TEACHER']), mathSupport: mathSupportExportOptionsSchema,
}).strict()
