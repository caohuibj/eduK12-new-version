import { z } from 'zod'
import { parseEducationPublicSourceKey } from '../education-tools/public-source.identity'
import { mathSupportTimeZoneSchema } from './learning-identity'
import { bandSchema, formSchema, knowledgeStateSchema } from './catalog'

const key = z.string().trim().min(1).max(200)
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const day = new Date(value + 'T00:00:00Z')
  return value >= '0001-01-01' && Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value
}, '请输入有效的 ISO 日期')

export const purposeSchema = z.enum(['COMPREHENSIVE', 'TARGETED', 'CLASS_SUPPORT'])

const knowledgeStatesSchema = z.record(z.string().regex(/^task_exposure\.[a-z0-9_]+$/), knowledgeStateSchema)
export const curriculumConfirmationSchema = z.object({
  teacherId: z.string().guid(), knowledgeStates: knowledgeStatesSchema,
}).strict()

export const compileRequestSchema = z.object({
  protocolKey: key,
  form: formSchema,
  ageMonths: z.number().int().min(0).max(1440).optional(),
  knowledgeStates: knowledgeStatesSchema,
  accommodations: z.object({
    neutralReadAloud: z.boolean(),
    inputMode: z.enum(['SELF', 'POINT_AND_RECORDER']),
    administrationTimeZone: mathSupportTimeZoneSchema.optional(),
    visualScale: z.number().min(1).max(3).optional(),
  }).strict(),
  explicitAlternative: z.literal('FULL_ORIGINAL_EXPERIENCE').nullish(),
  materialBandOverride: bandSchema.nullish(),
  overrideReason: z.string().trim().min(1).max(300).optional(),
  skipUnavailableSources: z.array(key).max(12).default([]),
  reuseSourceChoices: z.record(key, key.refine(value =>
    ['STANDARD_SCALE', 'COGNITIVE_CONFIG', 'COGNITIVE_PROFILE'].includes(parseEducationPublicSourceKey(value)?.kind ?? '')))
    .refine(choices => Object.keys(choices).length <= 8).optional(),
  optionalStudentTools: z.array(key).max(8).default([]),
  includeParentSituations: z.boolean().default(false),
  includeTeacherSituations: z.boolean().default(false),
}).strict().superRefine((value, ctx) => {
  if (Boolean(value.materialBandOverride) !== Boolean(value.overrideReason))
    ctx.addIssue({ code: 'custom', path: ['overrideReason'], message: '选择较低材料层时须同时记录原因' })
})
export type CompileRequest = z.input<typeof compileRequestSchema>

export const episodeReportQuerySchema = z.object({
  audience: z.enum(['STUDENT', 'PARENT', 'TEACHER_CASE', 'ADMIN_STATUS']),
  revision: z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().int().max(2_147_483_647)).optional(),
}).strict()

export const classReportQuerySchema = z.object({
  band: bandSchema,
  toolIdentity: key,
  dateWindow: z.string().transform(value => value.split('/')).pipe(z.tuple([date, date]))
    .refine(([from, to]) => from <= to, '开始日期不能晚于结束日期')
    .transform(([from, to]) => ({ from, to })),
}).strict()

export const schoolPeriodFieldsSchema = z.object({
  id: key, schoolId: key, label: z.string().trim().min(1).max(120), startsOn: date, endsOn: date,
}).strict()
export const schoolPeriodSchema = schoolPeriodFieldsSchema.refine(period => period.startsOn <= period.endsOn, '学校周期的日期顺序无效')

export const schoolRetentionPolicySchema = z.object({
  id: key, schoolId: key, version: z.number().int().positive().max(2_147_483_647),
  label: z.string().trim().min(1).max(120), retentionDays: z.number().int().positive().max(2_147_483_647),
  notice: z.string().trim().min(1).max(4000), active: z.boolean(),
}).strict()
