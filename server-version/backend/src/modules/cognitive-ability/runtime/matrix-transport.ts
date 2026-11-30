import type { CompositeCheckpointDb } from '../../assessment-runtime/composite-checkpoint.service'
import { advanceControlledCheckpoint, type ControlledSlotBinding } from '../../student-development/controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import type { FrozenCognitiveAbilityBinding } from '../contract/freeze'
import { advanceControlledMatrixState, controlledMatrixCheckpointStateSchema, type MatrixStepCommand } from './matrix-checkpoint'
import { assertMatrixSessionBinding, type ControlledMatrixMaterial, type ControlledMatrixTask } from './matrix-material'

const mismatch = () => new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')

export function advanceMatrixCheckpoint(db: CompositeCheckpointDb, input: {
  task: ControlledMatrixTask; matrixBinding: FrozenCognitiveAbilityBinding; material: ControlledMatrixMaterial
  binding: ControlledSlotBinding; seed: string; action: MatrixStepCommand; expectedRevision: number; now: Date
}) {
  const { task, matrixBinding, material, action } = input
  assertMatrixSessionBinding(task, material, matrixBinding)
  return advanceControlledCheckpoint(db, {
    ...input,
    advance(stored, now) {
      if (stored && (stored.kind !== 'COGNITIVE_ABILITY_MATRIX_V1' || stored.bindingHash !== matrixBinding.bindingHash)) {
        throw mismatch()
      }
      return advanceControlledMatrixState(material, stored ? controlledMatrixCheckpointStateSchema.parse(stored.state) : undefined, action, now)
    },
    serialize: state => ({ kind: 'COGNITIVE_ABILITY_MATRIX_V1', bindingHash: matrixBinding.bindingHash, state }),
  })
}
