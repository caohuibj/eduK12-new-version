import { z } from 'zod'
import type { CompositeCheckpointDb } from '../../assessment-runtime/composite-checkpoint.service'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { advanceControlledCheckpoint, type ControlledSlotBinding } from '../../student-development/controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import type { FrozenCognitiveAbilityBinding } from '../contract/freeze'
import {
  assertMemorySpeedEvidence, expectedSearchAnswer,
  type MemorySpeedForm, type MemorySpeedMaterial, type VerifiedMemorySpeedEvidence,
} from './materials'
import {
  memorySpeedFormWindowId, memorySpeedObservationSchema, memorySpeedResponseSchema, memorySpeedTimingSchema,
  type ValidMemorySpeedObservation, type MemorySpeedResponse,
} from './observations'
import { assertMemorySpeedPreflight, memorySpeedHashSchema, memorySpeedIdSchema } from './protocol'
import { projectMemorySpeedStep } from './administration'
import { scoreMemorySpeed } from './index'

const timestamp = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
const index = z.number().int().min(0).max(500)
const endReason = z.enum(['COMPLETED', 'WITHDRAWN', 'INSTRUCTION_NOT_MET', 'RESTART_REQUIRED'])
const stateSchema = z.object({
  phase: z.enum(['practice', 'formal', 'finished']),
  step: z.enum(['waiting', 'presenting', 'responding']),
  startsAt: timestamp,
  lastAt: timestamp,
  itemIndex: index,
  presentationIndex: z.number().int().min(0).max(11),
  practiceRound: z.number().int().min(0).max(1),
  practiceCorrect: z.number().int().min(0).max(6),
  readyAt: timestamp,
  presentationIssuedAt: timestamp.nullable(),
  presentedAt: timestamp.nullable(),
  exposureCompletedAt: timestamp.nullable(),
  cancellationResponse: memorySpeedObservationSchema.nullable(),
  windowOpenedAt: timestamp.nullable(),
  observations: z.array(memorySpeedObservationSchema).max(500),
  windows: z.array(memorySpeedTimingSchema.shape.windows.element).max(2),
  endReason: endReason.nullable(),
}).strict()
export type ControlledMemorySpeedState = z.infer<typeof stateSchema>

export const controlledMemorySpeedTranscriptSchema = z.object({
  kind: z.literal('COGNITIVE_ABILITY_MEMORY_SPEED_V1'),
  bindingHash: memorySpeedHashSchema,
  formHash: memorySpeedHashSchema,
  state: stateSchema,
}).strict()
export type ControlledMemorySpeedTranscript = z.infer<typeof controlledMemorySpeedTranscriptSchema>

export const controlledMemorySpeedCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start') }).strict(),
  z.object({ type: z.literal('refresh') }).strict(),
  z.object({ type: z.literal('present') }).strict(),
  z.object({ type: z.literal('commit'), command: z.discriminatedUnion('type', [
    z.object({ type: z.literal('exposed'), itemId: memorySpeedIdSchema,
      observedMs: z.number().int().min(0).max(60_000) }).strict(),
    z.object({ type: z.literal('interrupted'), itemId: memorySpeedIdSchema, reason: z.enum(['focus', 'asset', 'playback']) }).strict(),
    z.object({ type: z.literal('response'), itemId: memorySpeedIdSchema, response: memorySpeedResponseSchema }).strict(),
    z.object({ type: z.literal('skip'), itemId: memorySpeedIdSchema }).strict(),
    z.object({ type: z.literal('withdraw'), itemId: memorySpeedIdSchema }).strict(),
    z.object({ type: z.literal('deadline'), itemId: memorySpeedIdSchema }).strict(),
  ]) }).strict(),
])
export type ControlledMemorySpeedCommand = z.input<typeof controlledMemorySpeedCommandSchema>
const deviation = () => new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION')
const mismatch = () => new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')

export function supportsControlledMemorySpeed(form: MemorySpeedForm): boolean {
  return form.protocol.taskId !== 'T24' && !['auditory-examiner', 'examiner-paper'].includes(form.protocol.mode)
}

function hasExposure(item: MemorySpeedMaterial) {
  return item.kind === 'digit-sequence' || item.kind === 'letter-number-sequence'
    || item.kind === 'visual-sequence' || item.kind === 'spatial-grid'
}

function isRowTimed(form: MemorySpeedForm) {
  return form.protocol.taskId === 'T19' || form.protocol.taskId === 'T20'
}

function isTimed(form: MemorySpeedForm) {
  return isRowTimed(form) || ['T21', 'T22', 'T23'].includes(form.protocol.taskId)
}

function timedBlockId(form: MemorySpeedForm, item: MemorySpeedMaterial) {
  return isRowTimed(form) ? memorySpeedFormWindowId : item.itemId
}

function evaluatePractice(form: MemorySpeedForm, item: MemorySpeedMaterial, row: ValidMemorySpeedObservation) {
  const { response } = row
  if (item.kind !== response.kind) throw deviation()
  if (item.kind === 'coding' && response.kind === 'coding') {
    const reversed = form.protocol.mode === 'symbol-to-digit'
    return Boolean(form.codingMapping?.some(pair => reversed ? pair.symbol === item.cue && String(pair.digit) === response.answer
      : String(pair.digit) === item.cue && pair.symbol === response.answer))
  }
  if (item.kind === 'search' && response.kind === 'search') return response.present === expectedSearchAnswer(item)
  if (item.kind === 'cancellation' && response.kind === 'cancellation') {
    const expected = item.cells.flatMap((value, position) => item.targets.includes(value) ? [position] : [])
    return expected.length === new Set(response.selected).size && expected.every(position => response.selected.includes(position))
  }
  if (response.kind === 'naming' && item.kind === 'naming') return response.marks.length === item.cells.length
    && response.marks.every(mark => mark === 'correct' || mark === 'corrected')
  const result = scoreMemorySpeed({ form: { ...form, items: [item] }, observations: [row] })
  return (result.raw.kind === 'sequence' || result.raw.kind === 'spatial') && result.raw.completeCorrect === 1
}

function validResponse(item: MemorySpeedMaterial, response: MemorySpeedResponse) {
  if (item.kind !== response.kind) throw deviation()
}

function exposureStep(form: MemorySpeedForm, item: MemorySpeedMaterial, position: number) {
  const { timing } = form.protocol
  const { audioManifest } = form
  if (item.kind === 'digit-sequence' || item.kind === 'letter-number-sequence') {
    const asset = audioManifest?.assets.find(asset => asset.token === item.sequence[position])
    if (!asset) throw mismatch()
    const another = position < item.sequence.length - 1
    return { durationMs: asset.durationMs, gapMs: another ? timing.pacingMs! - asset.durationMs : 0, another }
  }
  if (item.kind === 'visual-sequence') {
    const another = position < item.sequence.length - 1
    return { durationMs: timing.presentationMs!, gapMs: another ? timing.isiMs! : timing.maskMs!, another }
  }
  if (item.kind === 'spatial-grid') return { durationMs: timing.presentationMs!, gapMs: position === 0 ? timing.isiMs! : 0, another: position === 0 }
  throw deviation()
}

function firstState(now: number): ControlledMemorySpeedState {
  return { phase: 'practice', step: 'waiting', startsAt: now, lastAt: now, itemIndex: 0, presentationIndex: 0,
    practiceRound: 0, practiceCorrect: 0, readyAt: now, presentationIssuedAt: null, presentedAt: null,
    exposureCompletedAt: null, cancellationResponse: null, windowOpenedAt: null, observations: [], windows: [], endReason: null }
}

export function advanceControlledMemorySpeedState(
  form: MemorySpeedForm,
  prior: ControlledMemorySpeedState | undefined,
  rawAction: ControlledMemorySpeedCommand,
  now: number,
) {
  const action = controlledMemorySpeedCommandSchema.parse(rawAction)
  if (!supportsControlledMemorySpeed(form) || (!prior && action.type !== 'start') || !timestamp.safeParse(now).success) throw mismatch()
  const state = prior ? { ...prior, observations: [...prior.observations], windows: [...prior.windows] } : firstState(now)
  if (now < state.lastAt) throw deviation()
  const current = () => state.phase === 'practice' ? form.practice[state.itemIndex]
    : state.phase === 'formal' ? form.items[state.itemIndex] : undefined
  let practiceFeedback: 'correct' | 'retry' | 'incorrect' | null = null
  const finish = (reason: z.infer<typeof endReason>) => {
    state.phase = 'finished'
    state.endReason = reason
  }
  const fixedDuration = form.protocol.timing.fixedDurationMs
  const closeWindow = (item: MemorySpeedMaterial, disposition: 'duration' | 'complete' | 'interrupted' | 'withdrawn') => {
    if (state.phase !== 'formal' || state.windowOpenedAt === null) return
    const openedAtMs = state.windowOpenedAt
    state.windows.push({ blockId: timedBlockId(form, item), openedAtMs,
      closedAtMs: fixedDuration === null ? now : Math.min(now, openedAtMs + fixedDuration), disposition })
    state.windowOpenedAt = null
  }
  const advanceItem = (item: MemorySpeedMaterial, row: z.infer<typeof memorySpeedObservationSchema>) => {
    if (state.phase === 'practice') {
      const passed = row.status === 'VALID' ? evaluatePractice(form, item, row) : false
      state.practiceCorrect += Number(passed)
      practiceFeedback = passed ? 'correct' : 'incorrect'
      state.itemIndex += 1
      if (state.itemIndex === form.practice.length) {
        if (state.practiceCorrect === form.practice.length) state.phase = 'formal'
        else if (state.practiceRound === 1) finish('INSTRUCTION_NOT_MET')
        else { state.practiceRound = 1; practiceFeedback = 'retry' }
        state.itemIndex = 0
        state.practiceCorrect = 0
      }
    } else {
      if (row.status === 'VALID') {
        const blockId = timedBlockId(form, item)
        const openedAtMs = state.windowOpenedAt
        const activeWindow = openedAtMs === null || fixedDuration === null ? null : {
          blockId, openedAtMs, closedAtMs: openedAtMs + fixedDuration, disposition: 'duration' as const,
        }
        const window = activeWindow ?? state.windows.find(window => window.blockId === blockId)
        scoreMemorySpeed({ form: { ...form, items: [item] }, observations: [row],
          ...(window ? { timing: { formHash: form.formHash, windows: [window] } } : {}) })
      }
      state.observations.push(row)
      state.itemIndex += 1
      if (state.itemIndex === form.items.length) {
        if (isRowTimed(form) && state.windowOpenedAt !== null) {
          state.step = 'waiting'
          state.readyAt = state.windowOpenedAt + fixedDuration!
          state.presentedAt = null
          state.exposureCompletedAt = null
          return
        }
        finish('COMPLETED')
      }
    }
    state.step = 'waiting'
    state.readyAt = now
    state.presentationIndex = 0
    state.presentationIssuedAt = null
    state.presentedAt = null
    state.exposureCompletedAt = null
    state.cancellationResponse = null
  }
  const item = current()
  const deadline = state.windowOpenedAt !== null && fixedDuration !== null ? state.windowOpenedAt + fixedDuration : null
  const record = (target: MemorySpeedMaterial, response: MemorySpeedResponse, responseAtMs: number): ValidMemorySpeedObservation => {
    validResponse(target, response)
    return { itemId: target.itemId, status: 'VALID', presentedAtMs: state.presentedAt!,
      ...(state.exposureCompletedAt === null ? {} : { exposureCompletedAtMs: state.exposureCompletedAt }),
      responseAtMs, response }
  }
  const missing = (target: MemorySpeedMaterial, reason: string, status: 'SKIPPED' | 'INVALID_TECH') =>
    ({ itemId: target.itemId, status, reason, ...(state.presentedAt === null ? {} : { presentedAtMs: state.presentedAt }) })
  const endTimedWindow = () => {
    if (state.phase !== 'formal' || !isRowTimed(form) || state.windowOpenedAt === null) throw deviation()
    closeWindow(item ?? form.items[form.items.length - 1], 'duration')
    if (item && state.presentedAt !== null) state.observations.push(missing(item, 'deadline', 'SKIPPED'))
    finish('COMPLETED')
  }

  if (action.type === 'refresh' && item && state.step === 'presenting') {
    advanceItem(item, missing(item, 'exposure-interrupted-by-refresh', 'INVALID_TECH'))
  } else if (action.type === 'present') {
    if (deadline !== null && now >= deadline && isRowTimed(form)) endTimedWindow()
    else {
      if (!item || state.step !== 'waiting' || now < state.readyAt) throw deviation()
      if (state.phase === 'formal' && isTimed(form) && state.windowOpenedAt === null) state.windowOpenedAt = now
      if (hasExposure(item) && state.exposureCompletedAt === null && state.presentationIndex > 0 && now > state.readyAt + 100) {
        advanceItem(item, missing(item, 'presentation-gap', 'INVALID_TECH'))
      } else if (hasExposure(item) && state.exposureCompletedAt === null) {
        state.presentationIssuedAt = now
        state.presentedAt ??= now
        state.step = 'presenting'
      } else {
        state.presentedAt ??= now
        state.step = 'responding'
      }
    }
  } else if (action.type === 'commit') {
    const move = action.command
    if (state.phase === 'finished' || move.itemId !== (item?.itemId ?? form.items[form.items.length - 1].itemId)) throw deviation()
    if (move.type === 'withdraw') {
      if (state.phase === 'formal' && item && state.windowOpenedAt !== null) closeWindow(item, 'withdrawn')
      finish('WITHDRAWN')
    } else if (move.type === 'deadline') {
      if (deadline === null || now < deadline) throw deviation()
      if (isRowTimed(form)) endTimedWindow()
      else if (item?.kind === 'cancellation' && state.step === 'responding') {
        closeWindow(item, 'duration')
        advanceItem(item, state.cancellationResponse ?? missing(item, 'deadline', 'SKIPPED'))
      } else throw deviation()
    } else {
      if (!item) throw deviation()
      if (move.type === 'interrupted') {
        if (state.phase === 'formal' && state.windowOpenedAt !== null) closeWindow(item, 'interrupted')
        advanceItem(item, missing(item, move.reason, 'INVALID_TECH'))
        if (state.phase === 'formal' && isTimed(form)) finish('RESTART_REQUIRED')
      } else if (move.type === 'exposed') {
        if (state.step !== 'presenting' || state.presentationIssuedAt === null) throw deviation()
        const { durationMs, gapMs, another } = exposureStep(form, item, state.presentationIndex)
        if (move.observedMs < durationMs - 35 || move.observedMs > durationMs + 100 || now - state.presentationIssuedAt < durationMs) {
          advanceItem(item, missing(item, 'presentation-timing', 'INVALID_TECH'))
        } else {
          // Device playback provides measured timing; client timing never replaces the server clock.
          state.readyAt = state.presentationIssuedAt + durationMs + gapMs
          if (another) state.presentationIndex += 1
          else state.exposureCompletedAt = state.readyAt
          state.step = 'waiting'
        }
      } else {
        if (state.step !== 'responding' || (deadline !== null && now >= deadline)) throw deviation()
        if (move.type === 'skip') {
          if (item.kind === 'cancellation' || item.kind === 'naming') throw deviation()
          advanceItem(item, missing(item, 'declined', 'SKIPPED'))
        } else {
          if (state.phase === 'formal' && item.kind === 'cancellation') {
            if (move.response.kind !== 'cancellation' || move.response.selected.some(position => position >= item.cells.length)) throw deviation()
            state.cancellationResponse = record(item, move.response, now)
          } else {
            if (state.phase === 'formal' && item.kind === 'naming') {
              if (move.response.kind !== 'naming' || move.response.marks.length !== item.cells.length) throw deviation()
              closeWindow(item, 'complete')
            }
            advanceItem(item, record(item, move.response, now))
          }
        }
      }
    }
  }
  state.lastAt = now
  const activeItem = current()
  const liveDeadline = state.windowOpenedAt !== null && fixedDuration !== null ? state.windowOpenedAt + fixedDuration : null
  const projected = activeItem ? projectMemorySpeedStep({ form, delivery: {
    formHash: form.formHash, lane: state.phase === 'formal' ? 'formal' : 'practice', itemIndex: state.itemIndex,
    part: state.step === 'waiting' ? { kind: 'wait' }
      : state.step === 'presenting' ? { kind: 'present', index: state.presentationIndex } : { kind: 'respond' },
  } }) : null
  return { state, view: { step: projected, practiceFeedback, endReason: state.endReason,
    readyInMs: state.step === 'waiting' && state.phase !== 'finished' ? Math.max(0, state.readyAt - now) : null,
    remainingMs: liveDeadline === null ? null : Math.max(0, liveDeadline - now) } }
}

export function assertControlledMemorySpeedBinding(form: MemorySpeedForm, binding: FrozenCognitiveAbilityBinding) {
  const orderedIds = binding.permutation.map(position => binding.itemIds[position])
  if (binding.taskId !== form.protocol.taskId || binding.ageBand !== form.protocol.ageBand
    || binding.bankVersion.key !== form.bankVersion || binding.formVersion.key !== form.formVersion
    || binding.assignedConfigIdentity.engineVersion !== form.protocol.protocolVersion
    || binding.assignedConfigIdentity.scoringVersion !== form.protocol.scoringVersion
    || (form.protocol.runRequirements.supervised && binding.assessorMode !== 'EXAMINER')
    || canonicalHash(orderedIds) !== canonicalHash(form.items.map(item => item.itemId))
    || canonicalHash(binding.practiceItemIds) !== canonicalHash(form.practice.map(item => item.itemId))) throw mismatch()
}

export function advanceMemorySpeedCheckpoint(db: CompositeCheckpointDb, input: {
  form: MemorySpeedForm
  frozenBinding: FrozenCognitiveAbilityBinding
  evidence: readonly VerifiedMemorySpeedEvidence[]
  preflight: unknown
  binding: ControlledSlotBinding
  seed: string
  action: ControlledMemorySpeedCommand
  expectedRevision: number
  now: Date
}) {
  const { form, frozenBinding } = input
  const action = controlledMemorySpeedCommandSchema.parse(input.action)
  assertControlledMemorySpeedBinding(form, frozenBinding)
  return advanceControlledCheckpoint(db, {
    ...input, action,
    advance(stored, now) {
      if (!stored) {
        assertMemorySpeedEvidence(form, input.evidence)
        assertMemorySpeedPreflight(form.protocol, input.preflight)
      }
      const transcript = stored ? controlledMemorySpeedTranscriptSchema.parse(stored) : undefined
      if (transcript && (transcript.bindingHash !== frozenBinding.bindingHash || transcript.formHash !== form.formHash)) throw mismatch()
      return advanceControlledMemorySpeedState(form, transcript?.state, action, now)
    },
    serialize: state => ({ kind: 'COGNITIVE_ABILITY_MEMORY_SPEED_V1', bindingHash: frozenBinding.bindingHash, formHash: form.formHash, state }),
  })
}

export function scoreControlledMemorySpeedTranscript(form: MemorySpeedForm, raw: unknown) {
  const transcript = controlledMemorySpeedTranscriptSchema.parse(raw)
  const { state } = transcript
  if (transcript.formHash !== form.formHash || state.phase !== 'finished' || state.endReason === null) throw mismatch()
  return scoreMemorySpeed({ form, observations: state.observations,
    ...(state.windows.length ? { timing: { formHash: form.formHash, windows: state.windows } } : {}) })
}
