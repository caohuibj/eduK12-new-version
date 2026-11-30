import { z } from 'zod'
import { CognitiveScoringInputError } from '../../cognitive/cognitive.types'

export const memorySpeedTaskIds = ['T12', 'T13', 'T14', 'T15', 'T16', 'T17', 'T18', 'T19', 'T20', 'T21', 'T22', 'T23', 'T24'] as const
export type MemorySpeedTaskId = typeof memorySpeedTaskIds[number]
export const memorySpeedAgeBands = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'] as const
export type MemorySpeedAgeBand = typeof memorySpeedAgeBands[number]

const modes = {
  T12: ['auditory-keyboard', 'auditory-examiner'],
  T13: ['auditory-keyboard', 'auditory-examiner'],
  T14: ['auditory-keyboard', 'auditory-examiner'],
  T15: ['auditory-keyboard', 'auditory-examiner'],
  T16: ['auditory-keyboard', 'auditory-examiner'],
  T17: ['picture', 'symbol'],
  T18: ['spatial-grid'],
  T19: ['digit-to-symbol', 'symbol-to-digit', 'examiner-paper'],
  T20: ['keyboard-search', 'touch-search'],
  T21: ['keyboard-cancellation', 'touch-cancellation'],
  T22: ['quantity-screen', 'quantity-paper'],
  T23: ['digit-naming', 'object-naming', 'hanzi-naming', 'color-naming'],
  T24: ['picture-choice', 'oral-meaning', 'word-choice'],
} as const satisfies Record<MemorySpeedTaskId, readonly string[]>

export type MemorySpeedMode = typeof modes[MemorySpeedTaskId][number]
export const memorySpeedIdSchema = z.string().min(1).max(100).regex(/^[a-zA-Z0-9_.:-]+$/)
export const memorySpeedHashSchema = z.string().regex(/^[a-f0-9]{64}$/)
const minAgeBand: Record<MemorySpeedTaskId, number> = {
  T12: 0, T13: 0, T14: 1, T15: 2, T16: 1, T17: 0, T18: 1,
  T19: 0, T20: 1, T21: 1, T22: 0, T23: 1, T24: 0,
}
const between = (min: number, max: number) => Array.from({ length: max - min + 1 }, (_, index) => min + index)
export const memorySpeedProtocolInputSchema = z.object({
  taskId: z.enum(memorySpeedTaskIds),
  ageBand: z.enum(memorySpeedAgeBands),
  mode: memorySpeedIdSchema,
  protocolVersion: z.literal('1.0.0'),
  scoringVersion: z.literal('1.0.0'),
  deviceProfile: memorySpeedIdSchema,
  /** A1 research variants have separate frozen identities. */
  searchTimeMs: z.union([z.literal(60_000), z.literal(90_000)]).optional(),
}).strict()
export type MemorySpeedProtocolInput = z.input<typeof memorySpeedProtocolInputSchema>

export type MemorySpeedSpatialRule = 'intersection' | 'union' | 'xor'
export type MemorySpeedProtocol = Readonly<{
  taskId: MemorySpeedTaskId
  ageBand: MemorySpeedAgeBand
  mode: MemorySpeedMode
  protocolVersion: '1.0.0'
  scoringVersion: '1.0.0'
  deviceProfile: string
  referenceMode: 'none'
  runRequirements: Readonly<{
    supervised: boolean
    audio: boolean
    letterLiteracy: boolean
    visualRecognition: boolean
    colorVision: boolean
    timingEvidence: boolean
  }>
  timing: Readonly<{
    presentationMs: number | null
    isiMs: number | null
    maskMs: number | null
    pacingMs: number | null
    fixedDurationMs: number | null
    delayWindowMs: readonly [number, number] | null
  }>
  design: Readonly<{
    fixedLengths: readonly number[]
    trialsPerLength: number | null
    runningSpans: readonly number[]
    formItems: number | null
    sheetItems: readonly [number, number] | null
    spatialGridSize: 2 | 3 | null
    rules: readonly MemorySpeedSpatialRule[]
    practiceItems: readonly [number, number]
    retrainLimit: 1
    formalFeedback: false
  }>
}>

export function memorySpeedError(message: string): never {
  throw new CognitiveScoringInputError(message)
}

export function createMemorySpeedProtocol(input: MemorySpeedProtocolInput): MemorySpeedProtocol {
  const { taskId, ageBand, mode, protocolVersion, scoringVersion, deviceProfile, searchTimeMs } =
    memorySpeedProtocolInputSchema.parse(input)
  const age = Number(ageBand[1])
  if (!(modes[taskId] as readonly string[]).includes(mode) || age < minAgeBand[taskId]) {
    memorySpeedError('Task mode or age band is outside the frozen memory and speed protocol')
  }
  if (searchTimeMs !== undefined && (taskId !== 'T20' || ageBand !== 'A1')) {
    memorySpeedError('An alternate search duration is only available in the A1 search protocol')
  }
  if (taskId === 'T23' && ((age === 1 && mode === 'hanzi-naming') || (age > 1 && !['digit-naming', 'hanzi-naming'].includes(mode)))) {
    memorySpeedError('Naming material is outside the age-specific protocol')
  }
  if (taskId === 'T24' && age === 0 && mode === 'word-choice') {
    memorySpeedError('The preschool association protocol requires pictures or oral responses')
  }
  const audio = ['T12', 'T13', 'T14', 'T15', 'T16'].includes(taskId)
  const fixedLengths = taskId === 'T12' ? between(age >= 3 ? 3 : 2, [4, 5, 7][age] ?? 9)
    : taskId === 'T13' ? between(2, [3, 4, 6][age] ?? 8)
    : taskId === 'T14' ? between(2, [0, 4, 6][age] ?? 8)
    : taskId === 'T15' ? between(2, 8)
    : taskId === 'T17' ? between(age >= 3 ? 3 : 2, [3, 5, 6][age] ?? 8)
    : []
  const runningSpans = taskId === 'T16' ? age === 1 ? [2, 3] : age === 2 ? [3, 4] : [3, 4, 5] : []
  const timed = ['T19', 'T20', 'T21', 'T22', 'T23'].includes(taskId)
  const fixedDurationMs = taskId === 'T19' ? age === 0 ? 45_000 : age === 1 ? 60_000 : 90_000
    : taskId === 'T20' ? age === 1 ? searchTimeMs ?? 60_000 : 120_000
    : taskId === 'T21' ? 60_000 : null
  const practiceItems: readonly [number, number] = taskId === 'T20' ? [6, 6]
    : audio || taskId === 'T17' ? [2, 3] : [2, 6]
  const rules: readonly MemorySpeedSpatialRule[] = taskId !== 'T18' ? []
    : age === 1 ? ['intersection'] : age <= 3 ? ['intersection', 'union'] : ['intersection', 'union', 'xor']
  const formItems = fixedLengths.length > 0 ? fixedLengths.length * (taskId === 'T17' && age === 0 ? 3 : 2)
    : taskId === 'T16' ? runningSpans.length * 4
    : taskId === 'T18' ? age === 1 ? 12 : age <= 3 ? 16 : 20
    : taskId === 'T21' || taskId === 'T22' || taskId === 'T23' ? 2
    : null
  return Object.freeze({
    taskId, ageBand, mode: mode as MemorySpeedMode, protocolVersion, scoringVersion, deviceProfile,
    referenceMode: 'none',
    runRequirements: Object.freeze({
      supervised: age === 0 || mode === 'auditory-examiner' || mode === 'examiner-paper'
        || taskId === 'T22' || taskId === 'T23' || mode === 'oral-meaning',
      audio,
      letterLiteracy: taskId === 'T15',
      visualRecognition: taskId === 'T17' || taskId === 'T22' || taskId === 'T23',
      colorVision: mode === 'color-naming',
      timingEvidence: audio || timed || taskId === 'T17' || taskId === 'T18' || taskId === 'T24',
    }),
    timing: Object.freeze({
      presentationMs: taskId === 'T17' ? 750 : taskId === 'T18' ? 1500 : taskId === 'T24' ? 2000 : null,
      isiMs: taskId === 'T17' ? 250 : taskId === 'T18' || taskId === 'T24' ? 500 : null,
      maskMs: taskId === 'T17' ? 500 : null,
      pacingMs: audio ? 1000 : null,
      fixedDurationMs,
      delayWindowMs: taskId === 'T24' ? Object.freeze([20 * 60_000, 30 * 60_000] as const) : null,
    }),
    design: Object.freeze({
      fixedLengths: Object.freeze(fixedLengths),
      trialsPerLength: fixedLengths.length ? taskId === 'T17' && age === 0 ? 3 : 2 : null,
      runningSpans: Object.freeze(runningSpans),
      formItems,
      sheetItems: taskId === 'T22' ? Object.freeze(age === 0 ? [20, 40] as const : [30, 30] as const)
        : taskId === 'T23' ? Object.freeze([30, 50] as const)
        : taskId === 'T24' ? Object.freeze(age === 0 ? [4, 4] as const : age === 1 ? [6, 6] as const : [8, 12] as const)
        : null,
      spatialGridSize: taskId !== 'T18' ? null : age === 1 ? 2 as const : 3 as const,
      rules: Object.freeze(rules),
      practiceItems: Object.freeze(practiceItems), retrainLimit: 1, formalFeedback: false,
    }),
  })
}

export const memorySpeedPreflightSchema = z.object({
  deviceProfile: memorySpeedIdSchema,
  assetsPreloaded: z.boolean(),
  hearingAndVolumeCheckPassed: z.boolean().default(false),
  visualRecognitionPassed: z.boolean().default(false),
  colorVisionCheckPassed: z.boolean().default(false),
  letterLiteracyConfirmed: z.boolean().default(false),
  examinerVerified: z.boolean().default(false),
}).strict()
export type MemorySpeedPreflight = z.input<typeof memorySpeedPreflightSchema>

/** The entry adapter resolves examiner authority and connects checks to the frozen device profile. */
export function assertMemorySpeedPreflight(protocol: MemorySpeedProtocol, record: unknown): void {
  const preflight = memorySpeedPreflightSchema.parse(record)
  const requirements = protocol.runRequirements
  if (preflight.deviceProfile !== protocol.deviceProfile || !preflight.assetsPreloaded
    || (requirements.audio && !preflight.hearingAndVolumeCheckPassed)
    || (requirements.visualRecognition && !preflight.visualRecognitionPassed)
    || (requirements.colorVision && !preflight.colorVisionCheckPassed)
    || (requirements.letterLiteracy && !preflight.letterLiteracyConfirmed)
    || (requirements.supervised && !preflight.examinerVerified)) {
    memorySpeedError('Required preflight checks are not complete for the frozen protocol')
  }
}
