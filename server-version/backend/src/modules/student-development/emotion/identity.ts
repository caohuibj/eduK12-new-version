import { z } from 'zod'
import { developmentBand } from '../plans'
import { PRIVATE_STUDENT_BANK_SHA256 } from '../private-bank'

export const emotionTestType = 'stu_emotion_context'
export const emotionVersion = '1.0.0'
export const emotionReportVersion = '3.0.0'
export const emotionConfigSchema = z.object({
  band: developmentBand, form: z.enum(['A', 'B']), materialDigest: z.literal(PRIVATE_STUDENT_BANK_SHA256),
  purpose: z.literal('SOCIAL_EMOTIONAL_EDUCATION'), administration: z.literal('STANDARD'),
  report: z.object({ reportVersion: z.literal(emotionReportVersion), referenceMode: z.literal('none') }).strict(),
}).strict()
export type EmotionConfig = z.infer<typeof emotionConfigSchema>
export const emotionConfigVersion = (config: Pick<EmotionConfig, 'band' | 'form'>) =>
  [emotionVersion + '-' + config.band, config.form].join('.').toLowerCase()

export function emotionConfig(band: EmotionConfig['band'], form: EmotionConfig['form']): EmotionConfig {
  return { band, form, materialDigest: PRIVATE_STUDENT_BANK_SHA256, purpose: 'SOCIAL_EMOTIONAL_EDUCATION',
    administration: 'STANDARD', report: { reportVersion: emotionReportVersion, referenceMode: 'none' } }
}

export function isEmotionIdentity(testType: string, engineVersion: string, scoringVersion: string) {
  return testType === emotionTestType && engineVersion === emotionVersion && scoringVersion === emotionVersion
}
