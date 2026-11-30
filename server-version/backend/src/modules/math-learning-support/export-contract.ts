import { z } from 'zod'
import { bandSchema, formSchema, roleSchema } from './catalog'

const uuid = z.string().guid()
const digest = z.string().regex(/^[a-f0-9]{64}$/)
export const mathSupportExportRequestSchema = z.object({
  profile: z.enum(['STATUS_ONLY', 'AUTHORIZED_SCORES', 'AUTHORIZED_RAW']),
  sourceScope: z.array(z.string().min(1).max(200)).max(50),
}).strict().refine(value => new Set(value.sourceScope).size === value.sourceScope.length)

const statusItem = z.object({
  role: roleSchema, status: z.string().min(1),
  coverage: z.array(z.object({
    slotKey: z.string().min(1), toolId: z.string().min(1), materialBand: bandSchema,
    status: z.enum(['READY', 'NOT_ADMINISTERED', 'SOURCE_ADMISSION_PENDING']),
  }).strict()),
}).strict()
const statusEntries = z.array(statusItem).max(5)
export const mathSupportStatusExportOptionsSchema = z.object({
  schemaVersion: z.literal(1),
  profile: z.literal('STATUS_ONLY'),
  schoolId: uuid, episodeId: uuid, actorId: uuid, revision: z.number().int().positive(),
  snapshotHash: digest.nullable(), createdAt: z.iso.datetime(),
  sourceScope: z.array(roleSchema).max(4),
  status: z.string(), band: bandSchema, form: formSchema, kitVersion: z.string().min(1),
  assignments: statusEntries,
  actions: z.array(z.object({ status: z.string().min(1), ownerRole: z.string().min(1), revision: z.number().int().positive() }).strict()),
}).strict()
export type MathSupportStatusExportOptions = z.output<typeof mathSupportStatusExportOptionsSchema>

export const mathSupportExportProvenanceSchema = z.object({
  version: z.literal(1), resourceType: z.literal('MATH_SUPPORT'), generation: uuid,
  creatorRole: z.enum(['ADMIN', 'TEACHER']), mathSupport: mathSupportStatusExportOptionsSchema,
}).strict()
