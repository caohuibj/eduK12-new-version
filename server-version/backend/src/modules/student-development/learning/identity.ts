import { z } from 'zod'
import type { LearningTask } from './materials'

export const learningIdentities = {
  M01: { testType: 'stu_challenge_choice', name: '学习挑战与努力选择', construct: '14.06' },
  M02: { testType: 'stu_motive_reengage', name: '困难之后的学习再投入', construct: '07.07' },
  M03: { testType: 'stu_learning_judgment', name: '学习判断与信心校准', construct: '15.03' },
  M04: { testType: 'stu_study_allocation', name: '自选学习资源分配', construct: '15.05' },
} as const
export const learningVersion = '1.0.0'
export const learningReportVersion = '3.0.0'
export const learningConfigVersion = (band: string, form: string) =>
  learningVersion + '-' + band.toLowerCase() + '.' + form.toLowerCase()

export const learningTaskFromIdentity = (
  testType: string, engineVersion: string, scoringVersion: string,
): LearningTask | undefined => {
  if (engineVersion !== learningVersion || scoringVersion !== learningVersion) return
  return (Object.keys(learningIdentities) as LearningTask[]).find(task => learningIdentities[task].testType === testType)
}

export const learningConfigSchema = z.object({
  band: z.enum(['G46', 'G79', 'G1012']),
  form: z.enum(['A', 'B']),
  materialDigest: z.string().regex(/^[a-f0-9]{64}$/),
  feedbackPolicyHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  report: z.object({ reportVersion: z.literal(learningReportVersion), referenceMode: z.literal('none') }).strict(),
}).strict()
export type LearningConfig = z.infer<typeof learningConfigSchema>
export const learningTranscriptKind = 'STUDENT_DEVELOPMENT_LEARNING_V1'
