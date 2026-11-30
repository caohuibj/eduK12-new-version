import type { CompositeCheckpointDb } from '../../assessment-runtime/composite-checkpoint.service'
import { advanceControlledCheckpoint, type ControlledSlotBinding, type ControlledStepCommand } from '../controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../private-bank'
import type { EmotionConfig } from './identity'
import { freezeEmotionPlan, type EmotionBank } from './materials'
import { emotionTranscript } from './scoring'
import { advanceEmotion, type EmotionState } from './steps'

export function advanceEmotionCheckpoint(db: CompositeCheckpointDb, input: {
  binding: ControlledSlotBinding; config: EmotionConfig; seed: string; bank: EmotionBank
  action: ControlledStepCommand; expectedRevision: number; now: Date
}) {
  const plan = freezeEmotionPlan(input.bank, input.config, input.seed)
  return advanceControlledCheckpoint<EmotionState, ReturnType<typeof advanceEmotion>['view']>(db, {
    ...input,
    advance(stored, now) {
      const parsed = stored ? emotionTranscript.safeParse(stored) : undefined
      if (parsed && !parsed.success) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
      return advanceEmotion(input.bank, plan, parsed?.data.state, input.action, now)
    },
    serialize: state => ({ kind: 'STUDENT_DEVELOPMENT_EMOTION_V1', state }),
  })
}
