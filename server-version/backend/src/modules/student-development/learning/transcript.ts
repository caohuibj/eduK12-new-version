import { z } from 'zod'
import { learningTranscriptKind } from './identity'

const itemId = z.string().min(1).max(80)
const optionId = z.enum(['A', 'B', 'C', 'D'])
const choice = z.enum(['retry', 'hint', 'switch', 'end'])
const reason = z.enum(['OMISSION_TIMEOUT', 'SKIPPED', 'FOCUS_LOSS'])
const confidence = z.union([z.literal(0), z.literal(25), z.literal(50), z.literal(75), z.literal(100)]).nullable()
const answer = z.object({ itemId, option: optionId.nullable(), interrupted: z.boolean().optional(), reason: reason.optional() })
const completion = z.object({
  phase: z.literal('finished'),
  planHash: z.string().regex(/^[a-f0-9]{64}$/),
  endReason: z.enum(['COMPLETED', 'EXITED', 'PRACTICE_NOT_UNDERSTOOD', 'TIME_LIMIT',
    'RESTART_REQUIRED', 'NO_CALIBRATED_CONTRAST', 'NO_CHALLENGE_CONTRAST']),
})
const calibration = z.array(answer).max(24)
const header = { kind: z.literal(learningTranscriptKind) }

export const learningTranscriptSchema = z.discriminatedUnion('task', [
  z.object({ ...header, task: z.literal('M01'), state: completion.extend({
    calibration, choices: z.array(z.object({
      choice: z.enum(['easy', 'hard']).nullable(), responses: z.array(answer).max(2),
    })).max(12),
  }) }),
  z.object({ ...header, task: z.literal('M02'), state: completion.extend({
    calibration, attempts: z.array(z.object({ initial: answer, choice: choice.nullable(), followup: answer.nullable() })).max(12),
  }) }),
  z.object({ ...header, task: z.literal('M03'), state: completion.extend({
    probabilityUnderstood: z.boolean(), studyInterrupted: z.boolean(),
    judgments: z.array(z.object({ itemId, level: confidence })).max(24),
    recognition: z.array(answer).max(24),
  }) }),
  z.object({ ...header, task: z.literal('M04'), state: completion.extend({
    rounds: z.array(z.object({
      groupId: z.enum(['X', 'Y']),
      pre: z.array(answer.extend({ level: confidence })).max(12),
      post: z.array(answer).max(12),
      restudied: z.array(itemId).max(6),
      feedbackOpened: z.array(itemId).max(12),
      interrupted: z.boolean(),
    })).max(2),
  }) }),
])
export type LearningTranscript = z.infer<typeof learningTranscriptSchema>
