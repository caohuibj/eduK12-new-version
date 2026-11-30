import { z } from 'zod'
import type { CompositeCheckpointDb } from '../../assessment-runtime/composite-checkpoint.service'
import { advanceControlledCheckpoint, type ControlledSlotBinding } from '../../student-development/controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import type { FrozenCognitiveAbilityBinding } from '../contract/freeze'
import { projectMatrixItem, scoreMatrixResponse, summarizeMatrixPilot, type MatrixPilotObservation } from '../matrix/runtime'
import { MatrixMaterialError, normalizeMatrixCell } from '../matrix/geometry'
import { assertMatrixSessionBinding, type ControlledMatrixMaterial, type ControlledMatrixTask } from './matrix-material'

const id = z.string().min(1).max(128)
const time = z.number().int().nonnegative()
const answerSchema = z.union([
  z.object({ itemId: id, optionId: id }).strict(),
  z.object({ itemId: id, finalComponents: z.array(z.unknown()).max(6) }).strict(),
])
const constructionEventSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('ADD'), itemId: id, sequence: time, component: z.unknown() }).strict(),
  z.object({ operation: z.literal('ROTATE'), itemId: id, sequence: time, position: time.max(8) }).strict(),
  z.object({ operation: z.literal('DELETE'), itemId: id, sequence: time, position: time.max(8) }).strict(),
  z.object({ operation: z.literal('UNDO'), itemId: id, sequence: time }).strict(),
])
const constructionEvents = z.array(constructionEventSchema).max(256).optional()
const recordSchema = z.discriminatedUnion('status', [
  z.object({ itemId: id, status: z.literal('ANSWERED'), elapsedMs: time, answer: answerSchema, constructionEvents }).strict(),
  z.object({ itemId: id, status: z.literal('SKIPPED') }).strict(),
  z.object({ itemId: id, status: z.literal('TECHNICAL_FAILURE') }).strict(),
  z.object({ itemId: id, status: z.literal('WITHDRAWN') }).strict(),
])
const stateSchema = z.object({
  formHash: z.string().regex(/^[a-f0-9]{64}$/),
  phase: z.enum(['practice', 'formal', 'finished']),
  startsAt: time,
  lastAt: time,
  position: time,
  practiceRound: z.union([z.literal(0), z.literal(1)]),
  correctPractice: time,
  observations: z.array(recordSchema).max(30),
  endReason: z.enum(['COMPLETED', 'WITHDRAWN', 'INSTRUCTION_NOT_MET']).nullable(),
}).strict()
type MatrixStepState = z.infer<typeof stateSchema>
export const controlledMatrixTranscriptSchema = z.object({
  kind: z.literal('COGNITIVE_ABILITY_MATRIX_V1'),
  bindingHash: z.string().regex(/^[a-f0-9]{64}$/),
  state: stateSchema.extend({
    phase: z.literal('finished'),
    endReason: stateSchema.shape.endReason.unwrap(),
  }),
}).strict()
export type ControlledMatrixTranscript = z.infer<typeof controlledMatrixTranscriptSchema>

export const matrixStepCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start') }).strict(),
  z.object({ type: z.literal('refresh') }).strict(),
  z.object({ type: z.literal('commit'), command: z.discriminatedUnion('type', [
    z.object({ type: z.literal('answer'), answer: answerSchema, elapsedMs: time.max(86_400_000), constructionEvents }).strict(),
    z.object({ type: z.literal('skip'), itemId: id }).strict(),
    z.object({ type: z.literal('technical_failure'), itemId: id }).strict(),
    z.object({ type: z.literal('withdraw') }).strict(),
  ]) }).strict(),
])
export type MatrixStepCommand = z.infer<typeof matrixStepCommandSchema>

const deviation = () => new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION')
const mismatch = () => new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')

function stepItem(material: ControlledMatrixMaterial, itemId: string) {
  const item = material.items.get(itemId)
  if (!item) throw mismatch()
  return { item, options: material.form.optionsPermutation[itemId] ?? item.optionIds }
}

function scoreCurrent(material: ControlledMatrixMaterial, itemId: string, answer: z.infer<typeof answerSchema>) {
  const { item, options } = stepItem(material, itemId)
  try { return scoreMatrixResponse(item, answer, options) }
  catch (cause) {
    if (cause instanceof MatrixMaterialError) throw deviation()
    throw cause
  }
}

export function advanceControlledMatrixState(material: ControlledMatrixMaterial, prior: MatrixStepState | undefined,
  action: MatrixStepCommand, now: number) {
  const initial: MatrixStepState = {
    formHash: material.form.formHash, phase: 'practice', startsAt: now, lastAt: now,
    position: 0, practiceRound: 0, correctPractice: 0, observations: [], endReason: null,
  }
  const state: MatrixStepState = prior ? { ...prior, observations: [...prior.observations] } : initial
  if (state.formHash !== material.form.formHash || now < state.lastAt || (!prior && action.type === 'commit')) throw mismatch()
  let practiceFeedback: 'correct' | 'incorrect' | 'repeat' | null = null
  if (action.type === 'commit') {
    if (state.phase === 'finished') throw deviation()
    const move = action.command
    if (move.type === 'withdraw') {
      if (state.phase === 'formal') {
        state.observations.push({ itemId: material.form.orderedItemIds[state.position], status: 'WITHDRAWN' })
      }
      state.phase = 'finished'
      state.endReason = 'WITHDRAWN'
    } else if (state.phase === 'practice') {
      const itemId = material.form.practiceItemIds[state.position]
      if (move.type !== 'answer' || itemId !== move.answer.itemId) throw deviation()
      const { correct } = scoreCurrent(material, itemId, move.answer)
      state.correctPractice += correct
      practiceFeedback = correct ? 'correct' : 'incorrect'
      state.position++
      if (state.position === material.form.practiceItemIds.length) {
        state.position = 0
        if (state.correctPractice === material.form.practiceItemIds.length) state.phase = 'formal'
        else if (state.practiceRound === 0) {
          state.practiceRound = 1
          state.correctPractice = 0
          practiceFeedback = 'repeat'
        } else {
          state.phase = 'finished'
          state.endReason = 'INSTRUCTION_NOT_MET'
        }
      }
    } else {
      const itemId = material.form.orderedItemIds[state.position]
      if (move.type === 'answer') {
        if (move.answer.itemId !== itemId || move.elapsedMs > now - state.lastAt + 1000) throw deviation()
        const result = scoreCurrent(material, itemId, move.answer)
        const trail = move.constructionEvents
        if (trail?.length && result.mode !== 'construction') throw deviation()
        const events = trail?.map((event, index) => {
          if (event.itemId !== itemId || event.sequence !== index + 1) throw deviation()
          if (event.operation !== 'ADD') return event
          try { return { ...event, component: normalizeMatrixCell([event.component])[0] } }
          catch { throw deviation() }
        })
        const answer = result.mode === 'construction' ? { itemId, finalComponents: result.finalComponents } : move.answer
        state.observations.push({ itemId, status: 'ANSWERED', answer, elapsedMs: move.elapsedMs,
          ...(events?.length ? { constructionEvents: events } : {}) })
      } else {
        if (move.itemId !== itemId) throw deviation()
        state.observations.push({ itemId, status: move.type === 'skip' ? 'SKIPPED' : 'TECHNICAL_FAILURE' })
      }
      state.position++
      if (state.position === material.form.orderedItemIds.length) {
        state.phase = 'finished'
        state.endReason = 'COMPLETED'
      }
    }
    state.lastAt = now
  }
  const itemId = state.phase === 'practice' ? material.form.practiceItemIds[state.position]
    : state.phase === 'formal' ? material.form.orderedItemIds[state.position] : null
  const projected = itemId ? stepItem(material, itemId) : null
  return {
    state,
    view: {
      phase: state.phase, position: state.position, practiceFeedback,
      count: state.phase === 'practice' ? material.form.practiceItemIds.length : material.form.orderedItemIds.length,
      breakSuggested: state.phase === 'formal' && now - state.startsAt >= (material.form.eligibility.band === 'A0' ? 15 : 30) * 60_000,
      item: projected ? projectMatrixItem(projected.item, projected.options) : null,
      endReason: state.endReason,
    },
  }
}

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
      return advanceControlledMatrixState(material, stored ? stateSchema.parse(stored.state) : undefined, action, now)
    },
    serialize: state => ({ kind: 'COGNITIVE_ABILITY_MATRIX_V1', bindingHash: matrixBinding.bindingHash, state }),
  })
}

export function scoreControlledMatrixTranscript(material: ControlledMatrixMaterial, transcript: ControlledMatrixTranscript) {
  const { state } = transcript
  if (state.formHash !== material.form.formHash) throw mismatch()
  const formal = material.form.orderedItemIds.map(itemId => stepItem(material, itemId).item)
  const observations: MatrixPilotObservation[] = state.observations.map((record, index) => {
    if (record.itemId !== formal[index]?.itemId) throw mismatch()
    if (record.status !== 'ANSWERED') return record
    return { itemId: record.itemId, status: 'ANSWERED',
      correct: scoreCurrent(material, record.itemId, record.answer).correct, elapsedMs: record.elapsedMs }
  })
  if ((state.endReason === 'COMPLETED' && observations.length !== formal.length)
    || (state.endReason === 'INSTRUCTION_NOT_MET' && observations.length !== 0)) throw mismatch()
  const practiceIncomplete = state.endReason === 'INSTRUCTION_NOT_MET'
    || (state.endReason === 'WITHDRAWN' && observations.length === 0)
  return summarizeMatrixPilot(formal, observations, practiceIncomplete ? ['PRACTICE_INCOMPLETE'] : [])
}
