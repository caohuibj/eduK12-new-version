import { z } from 'zod'
import { activeKeys, responseKeys, windowMs } from './protocol'

export const configSchema = z.object({
  totalTrials: z.union([z.literal(32), z.literal(64), z.literal(128)]),
  report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
}).strict()
const time = z.number().finite().nonnegative()
export const trialSchema = z.object({
  condition: z.union([z.literal(2), z.literal(4)]), target: z.enum(responseKeys),
  foreperiodMs: z.number().int().min(450).max(850), fixationAtMs: time, targetAtMs: time, endAtMs: time,
  answer: z.object({ key: z.enum(responseKeys), input: z.enum(['keyboard','touch','pointer']), atMs: time }).strict().nullable(),
  premature: z.boolean(), interrupted: z.boolean(),
}).strict().refine(row => activeKeys(row.condition).includes(row.target) &&
  (!row.answer || activeKeys(row.condition).includes(row.answer.key)), '选项与当前条件不符')
.refine(row => row.targetAtMs >= row.fixationAtMs && row.endAtMs >= row.targetAtMs &&
  (row.answer ? row.answer.atMs >= row.targetAtMs && row.answer.atMs < row.targetAtMs + windowMs && row.answer.atMs <= row.endAtMs :
    row.endAtMs >= row.targetAtMs + windowMs), '事件时间与图形呈现或两秒作答窗不符')
export type Config = z.infer<typeof configSchema>
export type Trial = z.infer<typeof trialSchema>
