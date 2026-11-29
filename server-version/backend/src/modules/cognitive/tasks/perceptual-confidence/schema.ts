import { z } from 'zod'

export const configSchema = z.object({
  totalTrials: z.union([z.literal(12), z.literal(60), z.literal(300)]),
  report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
}).strict()
const input = z.enum(['keyboard', 'touch', 'pointer', 'assistive']).nullable()
const duration = z.number().finite().nonnegative().nullable()

export const trialSchema = z.object({
  stimulusId: z.string().min(1).max(400),
  choice: z.enum(['left', 'right']).nullable(),
  confidence: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).nullable(),
  exposureMs: duration, judgmentMs: duration, confidenceMs: duration,
  choiceInput: input, confidenceInput: input,
  interrupted: z.boolean(),
}).strict().refine(r =>
  (r.exposureMs !== null || (r.interrupted && r.choice === null)) &&
  (r.choice !== null) === (r.judgmentMs !== null) &&
  (r.choice !== null) === (r.choiceInput !== null) &&
  (r.confidence !== null) === (r.confidenceMs !== null) &&
  (r.confidence !== null) === (r.confidenceInput !== null) &&
  (r.confidence === null || (r.choice !== null && !r.interrupted)),
  { message: 'A confidence rating requires a completed judgment and input provenance.' },
)
export type Config = z.infer<typeof configSchema>
export type Trial = z.infer<typeof trialSchema>
