import { z } from 'zod'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import { projectMatrixItem, scoreMatrixResponse, summarizeMatrixPilot, type MatrixPilotObservation } from '../matrix/runtime'
import {
  matrixAngles, matrixCellHash, matrixConstructionTools, maxMatrixComponents, MatrixMaterialError,
  normalizeMatrixCell, type MatrixComponent,
} from '../matrix/geometry'
import type { ControlledMatrixMaterial } from './matrix-material'

const id = z.string().min(1).max(128)
const time = z.number().int().nonnegative()
const answerSchema = z.union([
  z.object({ itemId: id, optionId: id }).strict(),
  z.object({ itemId: id, finalComponents: z.array(z.unknown()).max(maxMatrixComponents) }).strict(),
])
const constructionEventSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('ADD'), itemId: id, sequence: time, component: z.unknown() }).strict(),
  z.object({ operation: z.literal('ROTATE'), itemId: id, sequence: time, position: time.max(8) }).strict(),
  z.object({ operation: z.literal('DELETE'), itemId: id, sequence: time, position: time.max(8) }).strict(),
  z.object({ operation: z.literal('UNDO'), itemId: id, sequence: time }).strict(),
])
const constructionEvents = z.array(constructionEventSchema).max(256).optional()
const formalRecordFields = { itemId: id, presentedAtMs: time.optional() }
const rtSource = z.enum(['CLIENT_ELAPSED', 'UNAVAILABLE_AFTER_REFRESH', 'UNAVAILABLE_TO_CLIENT'])
const answerElapsedMs = time.max(86_400_000).nullable()
const recordSchema = z.discriminatedUnion('status', [
  z.object({ ...formalRecordFields, status: z.literal('ANSWERED'), elapsedMs: answerElapsedMs, rtSource: rtSource.optional(), answer: answerSchema, constructionEvents }).strict(),
  z.object({ ...formalRecordFields, status: z.literal('SKIPPED') }).strict(),
  z.object({ ...formalRecordFields, status: z.literal('TECHNICAL_FAILURE') }).strict(),
  z.object({ ...formalRecordFields, status: z.literal('WITHDRAWN') }).strict(),
])
export const controlledMatrixCheckpointStateSchema = z.object({
  formHash: z.string().regex(/^[a-f0-9]{64}$/),
  phase: z.enum(['practice', 'formal', 'finished']),
  startsAt: time,
  lastAt: time,
  position: time,
  practiceRound: z.union([z.literal(0), z.literal(1)]),
  correctPractice: time,
  timingRestored: z.boolean().optional(),
  observations: z.array(recordSchema).max(30),
  endReason: z.enum(['COMPLETED', 'WITHDRAWN', 'INSTRUCTION_NOT_MET']).nullable(),
}).strict()
type MatrixStepState = z.infer<typeof controlledMatrixCheckpointStateSchema>
export const controlledMatrixTranscriptSchema = z.object({
  kind: z.literal('COGNITIVE_ABILITY_MATRIX_V1'),
  bindingHash: z.string().regex(/^[a-f0-9]{64}$/),
  state: controlledMatrixCheckpointStateSchema.extend({
    phase: z.literal('finished'),
    endReason: controlledMatrixCheckpointStateSchema.shape.endReason.unwrap(),
  }),
}).strict()
export type ControlledMatrixTranscript = z.infer<typeof controlledMatrixTranscriptSchema>

export const matrixStepCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start') }).strict(),
  z.object({ type: z.literal('refresh') }).strict(),
  z.object({ type: z.literal('commit'), command: z.discriminatedUnion('type', [
    z.object({ type: z.literal('answer'), answer: answerSchema, elapsedMs: answerElapsedMs, constructionEvents }).strict(),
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

function replayConstructionEvents(
  itemId: string,
  trail: NonNullable<z.infer<typeof constructionEvents>>,
  answer: readonly MatrixComponent[],
) {
  let components: readonly MatrixComponent[] = []
  const history: (readonly MatrixComponent[])[] = []
  const validated = trail.map((event, index) => {
    if (event.itemId !== itemId || event.sequence !== index + 1) throw deviation()
    if (event.operation === 'UNDO') {
      const previous = history.pop()
      if (!previous) throw deviation()
      components = previous
      return event
    }
    history.push(components)
    if (event.operation === 'ADD') {
      let component: MatrixComponent
      try { [component] = normalizeMatrixCell([event.component]) } catch { throw deviation() }
      if (components.length >= maxMatrixComponents || components.some(existing => existing.position === component.position)) throw deviation()
      components = [...components, component]
      return { ...event, component }
    }
    const selected = components.find(component => component.position === event.position)
    if (!selected) throw deviation()
    if (event.operation === 'DELETE') {
      components = components.filter(component => component.position !== event.position)
      return event
    }
    if (!matrixConstructionTools.shapeTemplates.some(shape => shape.shapeId === selected.shapeId && shape.rotatable)) throw deviation()
    const orientation = matrixAngles[(selected.orientation / 90 + 1) % matrixAngles.length]
    components = components.map(component => component === selected ? { ...component, orientation } : component)
    return event
  })
  if (matrixCellHash(components) !== matrixCellHash(answer)) throw deviation()
  return validated
}

export function advanceControlledMatrixState(material: ControlledMatrixMaterial, prior: MatrixStepState | undefined,
  action: MatrixStepCommand, now: number, researchTimingItemIds?: ReadonlySet<string>) {
  const initial: MatrixStepState = {
    formHash: material.form.formHash, phase: 'practice', startsAt: now, lastAt: now,
    position: 0, practiceRound: 0, correctPractice: 0, observations: [], endReason: null,
  }
  const state: MatrixStepState = prior ? { ...prior, observations: [...prior.observations] } : initial
  if (!Number.isSafeInteger(now) || now < 0 || state.formHash !== material.form.formHash
    || now < state.lastAt || (!prior && action.type === 'commit')) throw mismatch()
  if ((state.phase === 'practice' && (state.position >= material.form.practiceItemIds.length || state.observations.length > 0))
    || (state.phase === 'formal' && (state.position >= material.form.orderedItemIds.length || state.position !== state.observations.length))) {
    throw mismatch()
  }
  let practiceFeedback: 'correct' | 'incorrect' | 'repeat' | null = null
  // A restored browser view has no trustworthy continuous stopwatch. Survey
  // does not persist read-only refresh mutations and sends its local loss as null.
  if (action.type !== 'commit' && prior?.phase === 'formal') state.timingRestored = true
  if (action.type === 'commit') {
    if (state.phase === 'finished') throw deviation()
    const move = action.command
    // Capture the server's prior formal-view timestamp only for grant-authorized items.
    // This records server dispatch, which is distinct from browser exposure.
    const observedItem = (itemId: string) => ({ itemId, ...(researchTimingItemIds?.has(itemId)
      ? { presentedAtMs: state.lastAt - state.startsAt } : {}) })
    if (move.type === 'withdraw') {
      if (state.phase === 'formal') {
        state.observations.push({ ...observedItem(material.form.orderedItemIds[state.position]), status: 'WITHDRAWN' })
      }
      state.phase = 'finished'
      state.endReason = 'WITHDRAWN'
    } else if (state.phase === 'practice') {
      const itemId = material.form.practiceItemIds[state.position]
      if (move.type !== 'answer' || itemId !== move.answer.itemId || move.constructionEvents?.length) throw deviation()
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
        if (move.answer.itemId !== itemId || (!state.timingRestored && move.elapsedMs !== null
          && move.elapsedMs > now - state.lastAt + 1000)) throw deviation()
        const result = scoreCurrent(material, itemId, move.answer)
        const trail = move.constructionEvents
        if (trail?.length && result.mode !== 'construction') throw deviation()
        const events = trail?.length && result.mode === 'construction'
          ? replayConstructionEvents(itemId, trail, result.finalComponents) : undefined
        const answer = result.mode === 'construction' ? { itemId, finalComponents: result.finalComponents } : move.answer
        const elapsedMs = state.timingRestored ? null : move.elapsedMs
        const source = state.timingRestored ? 'UNAVAILABLE_AFTER_REFRESH' : elapsedMs === null ? 'UNAVAILABLE_TO_CLIENT' : 'CLIENT_ELAPSED'
        state.observations.push({ ...observedItem(itemId), status: 'ANSWERED', answer, elapsedMs, rtSource: source,
          ...(events?.length ? { constructionEvents: events } : {}) })
      } else {
        if (move.itemId !== itemId) throw deviation()
        state.observations.push({ ...observedItem(itemId), status: move.type === 'skip' ? 'SKIPPED' : 'TECHNICAL_FAILURE' })
      }
      state.position++
      if (state.position === material.form.orderedItemIds.length) {
        state.phase = 'finished'
        state.endReason = 'COMPLETED'
      }
    }
    delete state.timingRestored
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

export function scoreControlledMatrixTranscript(material: ControlledMatrixMaterial, transcript: ControlledMatrixTranscript) {
  const { state } = transcript
  if (state.formHash !== material.form.formHash || state.lastAt < state.startsAt) throw mismatch()
  const formal = material.form.orderedItemIds.map(itemId => stepItem(material, itemId).item)
  const observations: MatrixPilotObservation[] = state.observations.map((record, index) => {
    if (record.itemId !== formal[index]?.itemId
      || (record.status === 'WITHDRAWN' && (state.endReason !== 'WITHDRAWN' || index !== state.observations.length - 1))
      || (record.presentedAtMs !== undefined && record.presentedAtMs > state.lastAt - state.startsAt)) throw mismatch()
    if (record.status !== 'ANSWERED') return record
    if (record.rtSource === undefined ? record.elapsedMs === null : (record.rtSource === 'CLIENT_ELAPSED') !== (record.elapsedMs !== null)) {
      throw mismatch()
    }
    return { itemId: record.itemId, status: 'ANSWERED',
      correct: scoreCurrent(material, record.itemId, record.answer).correct, elapsedMs: record.elapsedMs }
  })
  if ((state.endReason === 'COMPLETED' && observations.length !== formal.length)
    || (state.endReason === 'INSTRUCTION_NOT_MET' && observations.length !== 0)) throw mismatch()
  const practiceIncomplete = state.endReason === 'INSTRUCTION_NOT_MET'
    || (state.endReason === 'WITHDRAWN' && observations.length === 0)
  return summarizeMatrixPilot(formal, observations, practiceIncomplete ? ['PRACTICE_INCOMPLETE'] : [])
}
