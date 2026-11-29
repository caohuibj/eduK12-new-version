import { z } from 'zod'
import { actions, badges, fillerNumbers, retentionMs } from './protocol'
export const configSchema = z
  .object({
    totalTrials: z.union([z.literal(25), z.literal(49), z.literal(73)]),
    report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
  })
  .strict()
const clock = z.number().finite().nonnegative()
const card = z
  .object({
    kind: z.literal('card'),
    id: z.string().min(1).max(30),
    action: z.enum(actions).nullable(),
    onset: clock,
    ended: clock,
    input: z.enum(['keyboard', 'button']).nullable(),
    interrupted: z.boolean(),
    retention: z
      .object({
        elapsedMs: clock.min(retentionMs),
        fillerAnswers: z.array(z.enum(['单数', '双数'])).length(fillerNumbers.length),
        interrupted: z.boolean(),
      })
      .strict()
      .nullable(),
  })
  .strict()
  .refine(
    (row) =>
      row.ended >= row.onset &&
      (row.action !== null) === (row.input !== null) &&
      !(row.interrupted && row.action !== null),
  )
const probe = z
  .object({
    kind: z.literal('probe'),
    badge: z.enum([...badges, '记不清']).nullable(),
    action: z.enum([...actions, '记不清']).nullable(),
    interrupted: z.boolean(),
  })
  .strict()
  .refine((row) =>
    row.interrupted ? row.badge === null && row.action === null : row.badge !== null && row.action !== null,
  )
export const trialSchema = z.union([card, probe])
export type Config = z.infer<typeof configSchema>
export type Trial = z.infer<typeof trialSchema>
