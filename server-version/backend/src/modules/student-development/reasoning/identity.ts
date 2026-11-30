import { z } from 'zod'
import { developmentBand } from '../plans'
import type { ReasoningTask } from './materials'

export const reasoningIdentities = {
  G01: { testType: 'stu_matrix_hc', name: '高天花板矩阵候选', construct: '08.01' },
  G02: { testType: 'stu_logic_hc', name: '高阶多条件逻辑', construct: '08.02' },
  G03: { testType: 'stu_rotation_hc', name: '空间旋转', construct: '02.03' },
} as const
export const reasoningVersion = '1.0.0'
export const reasoningReportVersion = '3.0.0'
export const reasoningPhase = z.enum(['G_A', 'G_B', 'FULL_FIRST', 'FULL_SECOND'])
export type ReasoningPhase = z.infer<typeof reasoningPhase>
export const reasoningConfigSchema = z.object({
  band: developmentBand,
  form: z.enum(['A', 'B']),
  phase: reasoningPhase,
  materialDigest: z.string().regex(/^[a-f0-9]{64}$/),
  report: z.object({ reportVersion: z.literal(reasoningReportVersion), referenceMode: z.literal('none') }).strict(),
}).strict()
export type ReasoningConfig = z.infer<typeof reasoningConfigSchema>
export const reasoningConfigVersion = (config: Pick<ReasoningConfig, 'band' | 'form' | 'phase'>) =>
  [reasoningVersion + '-' + config.band, config.form, config.phase.replace('_', '-')].join('.').toLowerCase()

export function reasoningTaskFromIdentity(testType: string, engineVersion: string, scoringVersion: string): ReasoningTask | undefined {
  if (engineVersion !== reasoningVersion || scoringVersion !== reasoningVersion) return
  return (Object.keys(reasoningIdentities) as ReasoningTask[]).find(task => reasoningIdentities[task].testType === testType)
}
