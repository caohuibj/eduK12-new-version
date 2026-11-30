import { z } from 'zod'
import { formSchema } from './catalog'

export const mathLearningMaterialSha256 = '77d170b05384163b397e0f9a6d995b39e6bafe84018fd71bff8a4a2982198e35'
export const defaultMathSupportAdministrationTimeZone = 'Asia/Shanghai'
export const mathSupportTimeZoneSchema = z.string().min(1).max(100).refine(zone => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return /^[A-Za-z]/.test(zone)
  } catch {
    return false
  }
}, '请输入有效的施测地点时区')
export const mathLearningVersion = '1.0.0'
export const mathLearningTranscriptKind = 'MATH_SUPPORT_LEARNING_V1'
export const mathLearningBand = z.enum(['P1', 'P2', 'P3', 'J', 'H'])
export const mathLearningTestType = z.enum(['ml_math_challenge', 'ml_math_reengage', 'ml_math_monitor', 'ml_math_restudy'])
export type MathLearningType = z.infer<typeof mathLearningTestType>
export const mathLearningConfigSchema = z.object({
  band: mathLearningBand, form: formSchema, materialDigest: z.literal(mathLearningMaterialSha256),
  administrationTimeZone: mathSupportTimeZoneSchema.optional(),
  report: z.object({ reportVersion: z.literal(mathLearningVersion), referenceMode: z.literal('none') }).strict(),
}).strict()
export type MathLearningConfig = z.infer<typeof mathLearningConfigSchema>

export function getMathLearningType(testType: string, engineVersion: string, scoringVersion: string) {
  const type = mathLearningTestType.safeParse(testType)
  return type.success && engineVersion === mathLearningVersion && scoringVersion === mathLearningVersion ? type.data : null
}

export const mathLearningConfigVersion = (config: Pick<MathLearningConfig, 'band' | 'form'>) =>
  ['math', config.band.toLowerCase(), config.form.toLowerCase(), mathLearningVersion].join('-')
export const mathLearningModuleId = (type: MathLearningType, config: Pick<MathLearningConfig, 'band' | 'form'>) =>
  ['ml_math', config.band.toLowerCase(), config.form.toLowerCase(), type.slice('ml_math_'.length)].join('_')

export function getSchoolMathLearningType(testType: string, engineVersion: string, scoringVersion: string) {
  return getMathLearningType(testType, engineVersion, scoringVersion)
}
