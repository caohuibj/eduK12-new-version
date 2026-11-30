import { z } from 'zod'
import { bandSchema, formSchema } from './catalog'

export const mathCoreTestType = z.enum(['ml_number_relations', 'ml_representation_model', 'ml_reasoning_evidence'])
export type MathCoreTestType = z.infer<typeof mathCoreTestType>
export const mathCoreVersion = '1.0.0'
export const mathCoreTranscriptKind = 'MATH_SUPPORT_CORE_TASK_V1'
export const mathCoreMaterialSha256 = '0a38cd50b557a366abe9d21100919031ebedae5b1449aaef74900bba7aca9c95'
export const mathCoreConfigSchema = z.object({
  band: bandSchema, form: formSchema,
  materialDigest: z.literal(mathCoreMaterialSha256),
  neutralReadAloud: z.boolean(),
  report: z.object({ reportVersion: z.literal(mathCoreVersion), referenceMode: z.literal('none') }).strict(),
}).strict()
export type MathCoreConfig = z.infer<typeof mathCoreConfigSchema>

export function getMathCoreType(testType: string, engineVersion: string, scoringVersion: string) {
  const result = mathCoreTestType.safeParse(testType)
  return result.success && engineVersion === mathCoreVersion && scoringVersion === mathCoreVersion ? result.data : null
}

export function mathCoreTaskId(testType: MathCoreTestType, config: MathCoreConfig) {
  return [testType, config.band.toLowerCase(), config.form.toLowerCase()].join('_')
}

export function mathCoreConfigVersion(config: MathCoreConfig) {
  return ['math-support', config.band.toLowerCase(), config.form.toLowerCase(), mathCoreVersion].join('-')
}
