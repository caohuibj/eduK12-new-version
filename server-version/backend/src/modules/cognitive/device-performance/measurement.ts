import { z } from 'zod'
import { CognitiveScoringInputError, type ScoringTrial } from '../cognitive.types'
const station = z.string().regex(/^[A-Za-z0-9_-]{2,32}$/)
const details = {
  station,
  record: z.string().trim().min(1).max(100),
  measuredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  equipment: z.string().trim().min(1).max(200),
}
const basis = z.enum(['output-timestamp', 'context-clock'])
const ms = z.number().finite().min(-250).max(1000)
const audio = { basis, sampleRate: z.number().int().min(8000).max(384000), audioResidualMs: ms }
const calibration = z.discriminatedUnion('kind', [
  z
    .object({
      ...details,
      kind: z.literal('keyboard_audio'),
      ...audio,
      keyEventLagMs: z.number().finite().min(0).max(500),
    })
    .strict(),
  z.object({ ...details, kind: z.literal('audio_visual'), ...audio, displayResidualMs: ms }).strict(),
  z
    .object({
      ...details,
      kind: z.literal('pointer'),
      pointer: z.enum(['mouse', 'pen']),
      radiusPx: z.number().finite().min(40).max(600),
      maxPointErrorPx: z.number().finite().min(0).max(30),
    })
    .strict(),
])
export const stationField = station.optional()
export const programConfig = (material: string) =>
  z
    .object({
      totalTrials: z.union([z.literal(1), z.literal(2), z.literal(3)]),
      stimulusSetVersion: z.literal(material),
      calibration: calibration.optional(),
      report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
    })
    .strict()
    .refine(
      (c) =>
        !c.calibration ||
        c.calibration.kind ===
          (
            {
              'rhythm-sync-continuation-v1': 'keyboard_audio',
              'sound-induced-flash-v1': 'audio_visual',
              'reaching-rotation-washout-v1': 'pointer',
            } as Record<string, string>
          )[material],
      '校准记录与任务不符',
    )
export type Config = z.infer<ReturnType<typeof programConfig>>
export const time = z.number().finite().min(0).max(600000)
export const clockSchema = z
  .object({
    sampleRate: z.number().int().min(8000).max(384000),
    estimate: z.enum(['output-timestamp', 'context-clock']),
    latencyMs: z.number().finite().min(0).max(2000).nullable(),
  })
  .strict()
export function reject(message: string): never {
  throw new CognitiveScoringInputError(message)
}
export function increasing(values: number[]) {
  return values.every((n, i) => i === 0 || n > values[i - 1])
}
export function mean(xs: number[]) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}
export function deviation(xs: number[]) {
  const m = mean(xs)
  return m !== null && xs.length > 1
    ? Math.sqrt(xs.reduce((sum, v) => sum + (v - m) ** 2, 0) / (xs.length - 1))
    : null
}
export function observations<T extends { block: number; station?: string }>(
  material: string,
  schema: z.ZodType<T>,
  input: { config: Config; randomSeed?: string; trials: ScoringTrial<T>[] },
) {
  if (
    !input.randomSeed ||
    !programConfig(material).safeParse(input.config).success ||
    input.trials.length !== input.config.totalTrials
  )
    reject('冻结配置、材料数量或种子不符')
  return input.trials.map((t, i) => {
    const row = schema.parse(t.payload)
    if (row.station !== input.config.calibration?.station) reject('记录与冻结的施测台不符')
    if (t.trialIndex !== i || row.block !== i) reject('正式材料与记录顺序不符')
    return row
  })
}
export function result(metrics: Record<string, number | null>, valid: number, excluded: number) {
  return {
    score: 0,
    showProductIndex: false,
    metrics: { ...metrics, validBlocks: valid, excludedBlocks: excluded },
    qualityFlags: {
      noValid: valid === 0,
      excluded: excluded > 0,
      sparse: Object.values(metrics).some((v) => v === null),
    },
  }
}
