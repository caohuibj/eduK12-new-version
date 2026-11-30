import { z } from 'zod'
import { associationObservationPhases, type AssociationObservationPhase } from './administration'
import type { MemorySpeedMaterial } from './materials'
import { memorySpeedError, memorySpeedHashSchema, memorySpeedIdSchema } from './protocol'

const id = memorySpeedIdSchema
const num = z.number().int().min(0)
const time = num.max(Number.MAX_SAFE_INTEGER)
const letter = z.string().regex(/^[A-Za-z]$/)
const digit = num.max(9)
const mark = z.enum(['correct', 'corrected', 'error', 'omitted', 'uncertain'])

export const memorySpeedResponseSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('digit-sequence'), values: z.array(digit).max(12) }).strict(),
  z.object({ kind: z.literal('letter-number-sequence'), values: z.array(z.union([digit, letter])).max(8) }).strict(),
  z.object({ kind: z.literal('visual-sequence'), values: z.array(id).max(8) }).strict(),
  z.object({ kind: z.literal('spatial-grid'), positions: z.array(num.max(8)).max(9) }).strict(),
  z.object({
    kind: z.literal('coding'), answer: id, firstAnswer: id.optional(), correctionCount: num.max(100).default(0),
  }).strict(),
  z.object({ kind: z.literal('search'), present: z.boolean() }).strict(),
  z.object({ kind: z.literal('cancellation'), selected: z.array(num.max(499)).max(500) }).strict(),
  z.object({ kind: z.literal('naming'), marks: z.array(mark).max(50) }).strict(),
  z.object({ kind: z.literal('association'), responseId: id }).strict(),
  // Trusted adapter supplies resolved human rating from the frozen rubric and audited record.
  z.object({ kind: z.literal('association-rated'), correct: z.boolean(), reviewHash: memorySpeedHashSchema }).strict(),
])
export type MemorySpeedResponse = z.infer<typeof memorySpeedResponseSchema>
export type MemorySpeedResponseOf<K extends MemorySpeedResponse['kind']> = Extract<MemorySpeedResponse, { kind: K }>

const missingStatuses = ['SKIPPED', 'NOT_PRESENTED', 'INVALID_TECH', 'WITHDRAWN', 'PENDING_RATING', 'INVALID_PROTOCOL'] as const
export const memorySpeedStatuses = ['VALID', ...missingStatuses] as const
export type MemorySpeedStatus = typeof memorySpeedStatuses[number]
const observationFields = {
  itemId: id,
  phase: z.enum(associationObservationPhases).optional(),
  presentedAtMs: time.optional(),
  exposureCompletedAtMs: time.optional(),
  responseAtMs: time.optional(),
}
export const memorySpeedObservationSchema = z.union([
  z.object({ ...observationFields, status: z.literal('VALID'), response: memorySpeedResponseSchema }).strict(),
  z.object({ ...observationFields, status: z.enum(missingStatuses), reason: id }).strict(),
]).superRefine((observation, context) => {
  if (observation.exposureCompletedAtMs !== undefined && (observation.presentedAtMs === undefined
    || observation.exposureCompletedAtMs < observation.presentedAtMs)) {
    context.addIssue({ code: 'custom', message: 'Exposure receipt precedes stimulus presentation' })
  }
  if (observation.responseAtMs !== undefined && (observation.presentedAtMs === undefined
    || observation.responseAtMs < (observation.exposureCompletedAtMs ?? observation.presentedAtMs))) {
    context.addIssue({ code: 'custom', message: 'Response precedes stimulus presentation' })
  }
  if (observation.status === 'NOT_PRESENTED' && observation.presentedAtMs !== undefined) {
    context.addIssue({ code: 'custom', message: 'Unpresented trial has a presentation timestamp' })
  }
})
export type MemorySpeedObservationInput = z.input<typeof memorySpeedObservationSchema>
export type MemorySpeedObservation = z.infer<typeof memorySpeedObservationSchema>
export type ValidMemorySpeedObservation = Extract<MemorySpeedObservation, {status: 'VALID'}>
export type MemorySpeedStatusCounts = Record<MemorySpeedStatus, number>
export const emptyMemorySpeedStatusCounts = (): MemorySpeedStatusCounts => ({
  VALID: 0, SKIPPED: 0, NOT_PRESENTED: 0, INVALID_TECH: 0, WITHDRAWN: 0, PENDING_RATING: 0, INVALID_PROTOCOL: 0,
})

const associationKey = (itemId: string, phase?: AssociationObservationPhase) => JSON.stringify([itemId, phase ?? null])
export function indexMemorySpeedObservations(
  items: readonly MemorySpeedMaterial[],
  rows: readonly unknown[],
  association: boolean,
) {
  const allowed = new Map(items.map(item => [item.itemId, item]))
  const observations = new Map<string, MemorySpeedObservation>()
  for (const observation of z.array(memorySpeedObservationSchema).max(1000).parse(rows)) {
    const item = allowed.get(observation.itemId)
    if (!item || Boolean(observation.phase) !== association) memorySpeedError('Observation does not match a formal item and phase')
    if (observation.status === 'VALID' && observation.response.kind !== item.kind
      && !(item.kind === 'association' && observation.response.kind === 'association-rated')) {
      memorySpeedError('Response does not match the frozen trial')
    }
    const key = associationKey(observation.itemId, observation.phase)
    if (observations.has(key)) memorySpeedError('Duplicate frozen item response')
    observations.set(key, observation)
  }
  return (itemId: string, phase?: AssociationObservationPhase) => observations.get(associationKey(itemId, phase))
}

export const memorySpeedTimingSchema = z.object({
  formHash: memorySpeedHashSchema,
  windows: z.array(z.object({
    // Coding and search have one form window. Cancellation and naming bind windows to sheet IDs.
    blockId: id,
    openedAtMs: time,
    closedAtMs: time,
    disposition: z.enum(['complete', 'duration', 'interrupted', 'invalid-timing', 'withdrawn']),
  }).strict()).min(1).max(2),
}).strict()
export type MemorySpeedTiming = z.infer<typeof memorySpeedTimingSchema>
export type MemorySpeedTimingWindow = MemorySpeedTiming['windows'][number]

export const memorySpeedFormWindowId = 'form'

export function assertMemorySpeedExposure(row: ValidMemorySpeedObservation, minimumMs: number): void {
  const { presentedAtMs, exposureCompletedAtMs, responseAtMs } = row
  if (presentedAtMs === undefined || exposureCompletedAtMs === undefined || responseAtMs === undefined
    || exposureCompletedAtMs - presentedAtMs < minimumMs) {
    memorySpeedError('A valid response requires a complete timed presentation and a subsequent response')
  }
}

export function assertMemorySpeedResponseWindow(
  response: ValidMemorySpeedObservation,
  window: MemorySpeedTimingWindow,
): void {
  if (response.presentedAtMs === undefined || response.responseAtMs === undefined
    || response.presentedAtMs < window.openedAtMs || response.responseAtMs > window.closedAtMs
    || (window.disposition === 'duration' && response.responseAtMs === window.closedAtMs)) {
    memorySpeedError('Timed response is outside the frozen window')
  }
}
