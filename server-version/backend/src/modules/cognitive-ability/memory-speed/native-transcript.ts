import { z } from 'zod'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import { controlledAssociationTranscriptSchema, scoreControlledAssociationTranscript } from './association-checkpoint'
import { controlledMemorySpeedTranscriptSchema, scoreControlledMemorySpeedTranscript } from './checkpoint'
import { childAuditoryCheckpointSchema, scoreChildAuditoryDigitTranscript } from './compound'
import type { NativeMemorySpeedMaterial, ControlledMemorySpeedTask } from './native-material'
import { memorySpeedHashSchema } from './protocol'
import { nativeAssociationDeliveryTranscriptSchema } from './association-delivery'

export const controlledChildAuditoryTranscriptSchema = z.object({
  kind: z.literal('COGNITIVE_ABILITY_CHILD_DIGITS_V1'),
  bindingHash: memorySpeedHashSchema,
  formHash: memorySpeedHashSchema,
  state: childAuditoryCheckpointSchema,
}).strict()

export const associationFinalTranscriptSchema = z.discriminatedUnion('kind', [
  controlledAssociationTranscriptSchema, nativeAssociationDeliveryTranscriptSchema,
])

export const nativeMemorySpeedTranscriptSchema = z.discriminatedUnion('kind', [
  controlledMemorySpeedTranscriptSchema, controlledChildAuditoryTranscriptSchema, controlledAssociationTranscriptSchema, nativeAssociationDeliveryTranscriptSchema,
])
export type NativeMemorySpeedTranscript = z.infer<typeof nativeMemorySpeedTranscriptSchema>

export function scoreNativeMemorySpeedTranscript(task: ControlledMemorySpeedTask, material: NativeMemorySpeedMaterial, raw: unknown) {
  const transcript = nativeMemorySpeedTranscriptSchema.parse(raw)
  if (transcript.kind === 'COGNITIVE_ABILITY_CHILD_DIGITS_V1') {
    if (task !== 'T12-T13' || !material.compound || transcript.formHash !== material.compound.formHash)
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    return scoreChildAuditoryDigitTranscript(material.compound, transcript.state)
  }
  if (transcript.kind === 'COGNITIVE_ABILITY_ASSOCIATION_DELIVERY_V1') {
    if (task !== 'T24' || transcript.formHash !== material.form.formHash || transcript.state.phase !== 'finished')
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    const { association } = transcript.state
    return scoreControlledAssociationTranscript(material.form, transcript.bindingHash, association.schedule.attemptId, {
      kind: 'COGNITIVE_ABILITY_ASSOCIATION_V1', bindingHash: transcript.bindingHash, state: association,
    })
  }
  if (transcript.kind === 'COGNITIVE_ABILITY_ASSOCIATION_V1') {
    if (task !== 'T24') throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    return scoreControlledAssociationTranscript(material.form, transcript.bindingHash, transcript.state.schedule.attemptId, transcript)
  }
  if (task !== material.form.protocol.taskId || task === 'T24') throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  return scoreControlledMemorySpeedTranscript(material.form, transcript)
}
