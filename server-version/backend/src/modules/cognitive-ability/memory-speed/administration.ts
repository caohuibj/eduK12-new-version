import { z } from 'zod'
import { memorySpeedError, memorySpeedHashSchema, memorySpeedIdSchema } from './protocol'
import type { MemorySpeedForm } from './materials'

const timestamp = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
export const associationObservationPhases = ['training-1', 'training-2', 'training-3', 'immediate', 'delayed', 'recognition'] as const
export const activeAssociationPhases = ['training-1', 'training-2', 'training-3', 'immediate', 'delay-wait', 'delayed', 'recognition'] as const
export type AssociationObservationPhase = typeof associationObservationPhases[number]
export type ActiveAssociationPhase = typeof activeAssociationPhases[number]
const associationPhaseSchema = z.enum([...activeAssociationPhases, 'finished', 'withdrawn'])
const associationStatusSchema = z.enum(['VALID', 'INVALID_PROTOCOL'])
export const associationPhaseStateSchema = z.object({
  version: z.literal(1),
  attemptId: memorySpeedIdSchema,
  formHash: memorySpeedHashSchema,
  phase: associationPhaseSchema,
  phaseStartedAtMs: timestamp,
  immediateCompletedAtMs: timestamp.nullable(),
  delayStartedAtMs: timestamp.nullable(),
  delayStatus: associationStatusSchema.nullable(),
  completedPhases: z.array(z.enum(associationObservationPhases)).max(6),
  enteredPhaseTimesMs: z.array(timestamp).min(1).max(8),
}).strict()
export type AssociationPhaseState = Readonly<z.infer<typeof associationPhaseStateSchema>>

/** START stores this server-clock checkpoint with the existing whole-assessment attempt. */
export function startAssociationPhases(form: MemorySpeedForm, attemptId: string, serverNowMs: number): AssociationPhaseState {
  if (form.protocol.taskId !== 'T24') memorySpeedError('Association phases require a T24 form')
  return associationPhaseStateSchema.parse({
    version: 1, attemptId, formHash: form.formHash, phase: 'training-1', phaseStartedAtMs: serverNowMs,
    immediateCompletedAtMs: null, delayStartedAtMs: null, delayStatus: null, completedPhases: [], enteredPhaseTimesMs: [serverNowMs],
  })
}

export function validateAssociationState(form: MemorySpeedForm, attemptId: string, input: unknown): AssociationPhaseState {
  const state = associationPhaseStateSchema.parse(input)
  const expectedCompleted = state.phase === 'delay-wait' ? 4
    : state.phase === 'finished' ? 6 : activeAssociationPhases.indexOf(state.phase as ActiveAssociationPhase)
      - Number(state.phase === 'delayed' || state.phase === 'recognition')
  const phaseIndex = activeAssociationPhases.indexOf(state.phase as ActiveAssociationPhase)
  const requiredDelay = state.phase === 'delayed' || state.phase === 'recognition' || state.phase === 'finished'
  const delayWindow = form.protocol.timing.delayWindowMs
  if (state.formHash !== form.formHash || state.attemptId !== attemptId || form.protocol.taskId !== 'T24' || !delayWindow
    || (state.phase !== 'withdrawn' && state.completedPhases.length !== expectedCompleted)
    || (state.phase !== 'withdrawn' && state.enteredPhaseTimesMs.length !== (state.phase === 'finished' ? 8 : phaseIndex + 1))
    || state.enteredPhaseTimesMs.some((value, index, times) => index > 0 && value < times[index - 1])
    || (state.phase !== 'withdrawn' && state.enteredPhaseTimesMs[state.enteredPhaseTimesMs.length - 1] !== state.phaseStartedAtMs)
    || (state.immediateCompletedAtMs !== null && state.immediateCompletedAtMs !== state.enteredPhaseTimesMs[4])
    || (state.delayStartedAtMs !== null && state.delayStartedAtMs !== state.enteredPhaseTimesMs[5])
    || state.completedPhases.some((phase, index) => phase !== associationObservationPhases[index])
    || ((state.completedPhases.length >= 4) !== (state.immediateCompletedAtMs !== null))
    || (state.immediateCompletedAtMs !== null && state.immediateCompletedAtMs > state.phaseStartedAtMs)
    || (requiredDelay && (state.delayStartedAtMs === null || state.delayStatus === null))
    || (state.delayStartedAtMs === null && state.delayStatus !== null)
    || (state.delayStartedAtMs !== null && (state.immediateCompletedAtMs === null
      || state.delayStartedAtMs < state.immediateCompletedAtMs || state.delayStartedAtMs > state.phaseStartedAtMs))
    || (state.delayStatus === 'VALID' && (state.delayStartedAtMs === null || state.immediateCompletedAtMs === null
      || state.delayStartedAtMs - state.immediateCompletedAtMs < delayWindow[0]
      || state.delayStartedAtMs - state.immediateCompletedAtMs > delayWindow[1]))) {
    memorySpeedError('Association phase checkpoint does not match the frozen attempt and phase path')
  }
  return state
}

/** Compare-and-set the expected phase in the controlled checkpoint transaction; use the server clock. */
export function advanceAssociationPhase(input: {
  form: MemorySpeedForm
  attemptId: string
  state: AssociationPhaseState
  expectedPhase: ActiveAssociationPhase
  serverNowMs: number
  disposition?: 'submitted' | 'withdrawn' | 'integrity-failed'
}): AssociationPhaseState {
  const { form, attemptId, expectedPhase, disposition = 'submitted' } = input
  const state = validateAssociationState(form, attemptId, input.state)
  const serverNowMs = timestamp.parse(input.serverNowMs)
  if (state.phase !== expectedPhase || serverNowMs < state.phaseStartedAtMs) {
    memorySpeedError('Association phase is stale or server time moved backwards')
  }
  if (disposition === 'withdrawn') return { ...state, phase: 'withdrawn', phaseStartedAtMs: serverNowMs }

  const next = activeAssociationPhases[activeAssociationPhases.indexOf(expectedPhase) + 1] ?? 'finished'
  if (expectedPhase === 'delay-wait') {
    const [min, max] = form.protocol.timing.delayWindowMs!
    const elapsed = serverNowMs - state.immediateCompletedAtMs!
    if (elapsed < min) memorySpeedError('The server-controlled recall interval is still in progress')
    return {
      ...state, phase: 'delayed', phaseStartedAtMs: serverNowMs, delayStartedAtMs: serverNowMs,
      enteredPhaseTimesMs: [...state.enteredPhaseTimesMs, serverNowMs],
      delayStatus: elapsed <= max && disposition === 'submitted' ? 'VALID' : 'INVALID_PROTOCOL',
    }
  }
  if (expectedPhase.startsWith('training-')) {
    const { presentationMs, isiMs } = form.protocol.timing
    const minimumRoundMs = (presentationMs! + isiMs!) * form.items.length - isiMs!
    if (serverNowMs - state.phaseStartedAtMs < minimumRoundMs || disposition === 'integrity-failed') {
      memorySpeedError('Training round did not complete its frozen exposure schedule')
    }
  } else if (expectedPhase !== 'delayed' && disposition === 'integrity-failed') {
    memorySpeedError('Integrity failure requires stopping the association attempt')
  }
  return {
    ...state, phase: next, phaseStartedAtMs: serverNowMs,
    immediateCompletedAtMs: expectedPhase === 'immediate' ? serverNowMs : state.immediateCompletedAtMs,
    delayStatus: expectedPhase === 'delayed' && disposition === 'integrity-failed' ? 'INVALID_PROTOCOL' : state.delayStatus,
    completedPhases: [...state.completedPhases, expectedPhase],
    enteredPhaseTimesMs: [...state.enteredPhaseTimesMs, serverNowMs],
  }
}

export const memorySpeedDeliveryStateSchema = z.object({
  formHash: memorySpeedHashSchema,
  lane: z.enum(['practice', 'formal']),
  itemIndex: z.number().int().min(0).max(499),
  part: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('present'), index: z.number().int().min(0).max(11) }).strict(),
    z.object({ kind: z.literal('respond') }).strict(),
    z.object({ kind: z.literal('wait'), visualPause: z.enum(['blank', 'mask']).optional() }).strict(),
  ]),
}).strict()
export type MemorySpeedDeliveryState = z.infer<typeof memorySpeedDeliveryStateSchema>

/**
 * Project one authorized step. The host advances the delivery checkpoint transactionally, suppresses
 * replay of exposure steps, and only issues a respond step after confirmed presentation.
 */
export function projectMemorySpeedStep(input: {
  form: MemorySpeedForm
  delivery: MemorySpeedDeliveryState
  association?: { attemptId: string; state: AssociationPhaseState }
}) {
  const { form } = input
  const delivery = memorySpeedDeliveryStateSchema.parse(input.delivery)
  const { lane, itemIndex, part } = delivery
  if (delivery.formHash !== form.formHash) memorySpeedError('Delivery checkpoint belongs to another form')
  const item = form[lane === 'formal' ? 'items' : 'practice'][itemIndex]
  if (!item) memorySpeedError('Delivery checkpoint is outside the frozen form')
  const { timing, mode } = form.protocol
  const header = { itemId: item.itemId, taskId: form.protocol.taskId, kind: item.kind, timing, mode, lane } as const
  const instructions = item.kind === 'digit-sequence' && item.span !== undefined ? { span: item.span }
    : item.kind === 'spatial-grid' ? { rule: item.rule } : {}
  if (part.kind === 'wait') return { ...header, ...instructions, stage: 'wait' as const, ...(part.visualPause ? { visualPause: part.visualPause } : {}) }
  if (item.kind === 'digit-sequence' || item.kind === 'letter-number-sequence') {
    if (part.kind === 'respond') return { ...header, stage: 'respond' as const, responseLimit: item.kind === 'digit-sequence' ? item.span ?? item.sequence.length : item.sequence.length }
    const token = item.sequence[part.index]
    const asset = form.audioManifest?.assets.find(asset => asset.token === token)
    if (!asset) memorySpeedError('Frozen audio stimulus is unavailable for this presentation step')
    return { ...header, stage: 'present' as const, media: 'audio' as const, assetId: asset.assetId, durationMs: asset.durationMs,
      span: item.kind === 'digit-sequence' ? item.span ?? null : null }
  }
  if (item.kind === 'visual-sequence') {
    if (part.kind === 'respond') return { ...header, stage: 'respond' as const, responseLimit: item.sequence.length, responsePool: item.responsePool }
    const assetId = item.sequence[part.index]
    if (!assetId) memorySpeedError('Visual stimulus is outside its authorized presentation step')
    return { ...header, stage: 'present' as const, media: 'image' as const, assetId, maskAfterExposure: part.index === item.sequence.length - 1 }
  }
  if (item.kind === 'spatial-grid') {
    const attributes = { gridSize: item.gridSize, rule: item.rule }
    if (part.kind === 'respond') return { ...header, ...attributes, stage: 'respond' as const }
    if (part.index > 1) memorySpeedError('Spatial stimulus is outside its presentation step')
    return { ...header, ...attributes, stage: 'present' as const,
      targets: part.index === 0 ? item.first : item.second, distractors: part.index === 0 ? item.nonTargetsFirst : item.nonTargetsSecond }
  }
  if (item.kind === 'association') {
    if (!input.association) memorySpeedError('Association requires an authorized checkpoint')
    const state = validateAssociationState(form, input.association.attemptId, input.association.state)
    if (state.phase === 'delay-wait') return { ...header, stage: 'wait' as const }
    if (state.phase === 'withdrawn' || state.phase === 'finished') memorySpeedError('Association attempt has ended')
    if (state.phase.startsWith('training-') && part.kind === 'present') {
      if (part.index !== 0) memorySpeedError('Association training step may expose only the current pair')
      return { ...header, stage: 'present' as const, phase: state.phase, cue: item.cue, sampleAsset: item.meaningAssetId }
    }
    if (part.kind !== 'respond') memorySpeedError('Recall and recognition do not expose the learned meaning')
    const choices = state.phase === 'recognition' ? item.recognitionChoices : item.recallChoices
    return { ...header, stage: 'respond' as const, phase: state.phase, cue: item.cue,
      choices: choices?.map(choice => ({ responseId: choice.meaningId, assetId: choice.assetId })) ?? null }
  }
  if (part.kind !== 'respond') memorySpeedError('This task has no separate exposure step')
  switch (item.kind) {
    case 'coding': return { ...header, stage: 'respond' as const, cue: item.cue, legend: form.codingMapping }
    case 'search': return { ...header, stage: 'respond' as const, targets: item.targets, row: item.row }
    case 'cancellation': return { ...header, stage: 'respond' as const, columns: item.columns, cells: item.cells, targets: item.targets }
    case 'naming': return { ...header, stage: 'respond' as const, cues: item.cells.map(cell => cell.cueId) }
  }
}
