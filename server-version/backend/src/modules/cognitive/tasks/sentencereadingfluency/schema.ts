import { z } from 'zod'
import { bankVersion, gradeMin } from './protocol'
const clock = z.number().finite().nonnegative()
const band = z.enum(['g1-2','g3-4','g5-6'])
export const readingConfigSchema = z.object({
  gradeBand: band, minimumGrade:z.number().int(), maximumGrade:z.number().int(), profile: z.enum(['experience','standard','research']),
  bankVersion: z.literal(bankVersion), windowMs: z.union([z.literal(60000),z.literal(180000)]),
  totalTrials: z.literal(1), itemLimit: z.literal(48),
  report: z.object({reportVersion:z.literal('3.0.0'),referenceMode:z.literal('none')}).strict(),
}).strict().refine(c => c.minimumGrade === gradeMin[c.gradeBand] && c.maximumGrade === c.minimumGrade+1, '年级与材料不符').refine(c => c.windowMs === (c.profile === 'experience' ? 60000 : 180000), '时限与施测档不符')
const row = z.object({
  itemId: z.string().min(1).max(80), onsetMs: clock, action: z.enum(['judgment','skip','unfinished']),
  choice: z.boolean().nullable(), actionMs: clock.nullable(),
}).strict()
export const readingTrialSchema = z.object({
  phase: z.literal('test'), gradeBand: band, bankVersion: z.literal(bankVersion),
  startedAtPerfMs: clock, endedAtPerfMs: clock, responseDurationMs: clock,
  endReason: z.enum(['deadline','bank_exhausted','window_blur','visibility_lost']), interrupted: z.boolean(),
  rows: z.array(row).min(1).max(48),
}).strict()
