import { z } from 'zod'
import { cueTypes, flankerTypes } from './protocol'

export const antConfigSchema = z.object({
  totalTrials: z.union([z.literal(48), z.literal(96), z.literal(288)]),
  stimulusSetVersion: z.literal('browser-arrows-2.0.0'),
  report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
}).strict()

const ms = z.number().finite().nonnegative()
export const antTrialSchema = z.object({
  cue: z.enum(cueTypes),
  flanker: z.enum(flankerTypes),
  direction: z.enum(['left', 'right']),
  location: z.enum(['top', 'bottom']),
  preCueMs: z.number().int().min(400).max(1599),
  // Times are measured on one performance clock relative to the initial fixation frame.
  cueOnMs: ms, cueOffMs: ms, targetOnMs: ms, targetOffMs: ms, endMs: ms,
  answer: z.object({ direction: z.enum(['left', 'right']), input: z.enum(['keyboard', 'pointer', 'touch']), atMs: ms }).strict().nullable(),
  premature: z.boolean(), interrupted: z.boolean(),
}).strict().superRefine((t, ctx) => {
  const phases = [t.cueOnMs, t.cueOffMs, t.targetOnMs, t.targetOffMs, t.endMs]
  if (phases.some((value, i) => i > 0 && value < phases[i - 1])) {
    ctx.addIssue({ code: 'custom', message: 'ANT stage timestamps must be in presentation order' })
  }
  if (t.answer && (t.answer.atMs < t.targetOnMs || t.answer.atMs > t.targetOffMs || t.answer.atMs - t.targetOnMs >= 1700)) {
    ctx.addIssue({ code: 'custom', message: 'ANT response outside the visible target window' })
  }
})

export type AntConfig = z.infer<typeof antConfigSchema>
export type AntTrial = z.infer<typeof antTrialSchema>
