import { z } from 'zod'
import { bankVersion } from './protocol'
const band = z.enum(['g1-2', 'g3-4', 'g5-6']),
  form = z.enum(['A', 'B'])
export const oralConfigSchema = z
  .object({
    gradeBand: band,
    form,
    bankVersion: z.literal(bankVersion),
    profile: z.enum(['experience', 'standard', 'research']),
    totalTrials: z.union([z.literal(6), z.literal(12)]),
    report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
  })
  .strict()
  .refine((c) => c.totalTrials === (c.profile === 'experience' ? 6 : 12), '题量与冻结档次不符')
export const oralTrialSchema = z
  .object({
    phase: z.literal('test'),
    itemId: z.string().min(1).max(40),
    gradeBand: band,
    form,
    bankVersion: z.literal(bankVersion),
    outcome: z.enum(['correct', 'self_corrected', 'error', 'no_response', 'uncertain']),
    acceptedReading: z.number().int().nonnegative().nullable(),
    errorKind: z.enum(['syllable_or_word', 'tone', 'partial', 'other']).nullable(),
    background: z
      .object({
        mandarinExposure: z.enum(['regular', 'occasional', 'unknown']),
        priorForm: z.enum(['first', 'seen', 'unknown']),
      })
      .strict(),
  })
  .strict()
  .refine(
    (t) => (t.outcome === 'correct' || t.outcome === 'self_corrected') === (t.acceptedReading !== null),
    '正确或自纠必须标明实际接受的读音',
  )
  .refine((t) => (t.outcome === 'error') === (t.errorKind !== null), '读错时需记录错误类型')
