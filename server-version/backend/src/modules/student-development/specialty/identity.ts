import { z } from 'zod'
import { developmentBand } from '../plans'
import { PRIVATE_STUDENT_BANK_SHA256, StudentDevelopmentProtocolError } from '../private-bank'
import { dynamicDomain } from './materials'

export const specialtyIdentities = {
  G04: { testType: 'stu_gifted_dynamic', name: '新规则习得与结构迁移', primary: '08.01' },
  G05: { testType: 'stu_math_structure', name: '数学结构发现与证明', primary: '08.02' },
  G06: { testType: 'stu_science_evidence', name: '科学假设与证据推理', primary: '08.04' },
  G07: { testType: 'stu_creative_problem', name: '创造性问题解决', primary: '08.06' },
} as const
export type SpecialtyTask = keyof typeof specialtyIdentities
export const specialtyVersion = '1.0.0'
export const specialtyReportVersion = '3.0.0'
const common = z.object({
  band: developmentBand, form: z.enum(['A', 'B']), digest: z.literal(PRIVATE_STUDENT_BANK_SHA256),
  report: z.object({ reportVersion: z.literal(specialtyReportVersion), referenceMode: z.literal('none') }).strict(),
})
const mode = z.enum(['standard', 'research'])
export const dynamicConfigSchema = common.extend({
  task: z.literal('G04'), domain: dynamicDomain, visit: z.enum(['INITIAL', 'DELAY']),
}).strict()
export const scienceConfigSchema = common.extend({ task: z.literal('G06'), mode }).strict()
export const mathConfigSchema = common.extend({ task: z.literal('G05'), mode }).strict()
export const creativeConfigSchema = common.extend({ task: z.literal('G07'), mode }).strict()
export const specialtyConfigSchema = z.discriminatedUnion('task', [dynamicConfigSchema, mathConfigSchema, scienceConfigSchema, creativeConfigSchema])
export type SpecialtyConfig = z.infer<typeof specialtyConfigSchema>
export type DynamicConfig = z.infer<typeof dynamicConfigSchema>
export type ScienceConfig = z.infer<typeof scienceConfigSchema>

export const specialtyConfigVersion = (config: SpecialtyConfig) => {
  const scope = config.task === 'G04' ? config.domain + '.' + config.visit : config.mode
  return [specialtyVersion + '-' + config.band, config.form, scope].join('.').toLowerCase()
}
type SpecialtyScope = { [Task in SpecialtyTask]: Omit<Extract<SpecialtyConfig, { task: Task }>, 'digest' | 'report'> }[SpecialtyTask]
export function specialtyConfig<Scope extends SpecialtyScope>(scope: Scope): Extract<SpecialtyConfig, { task: Scope['task'] }> {
  return specialtyConfigSchema.parse({ ...scope, digest: PRIVATE_STUDENT_BANK_SHA256,
    report: { reportVersion: specialtyReportVersion, referenceMode: 'none' } }) as Extract<SpecialtyConfig, { task: Scope['task'] }>
}
export function specialtyTaskFromIdentity(testType: string, engineVersion: string, scoringVersion: string): SpecialtyTask | undefined {
  if (engineVersion !== specialtyVersion || scoringVersion !== specialtyVersion) return
  return (Object.keys(specialtyIdentities) as SpecialtyTask[]).find(task => specialtyIdentities[task].testType === testType)
}
export function assertSpecialtySlot(config: SpecialtyConfig, expected: { task: SpecialtyTask; configVersion: string; profile: string }) {
  if (expected.task !== config.task || expected.configVersion !== specialtyConfigVersion(config)
    || (config.task === 'G04' ? !['standard', 'research'].includes(expected.profile) : expected.profile !== config.mode)) {
    throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  }
}
