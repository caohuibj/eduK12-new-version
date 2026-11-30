import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { z } from 'zod'
import { retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import { developmentBand } from '../plans'

export const PRIVATE_STUDENT_BANK_SHA256 = 'c490479448c685baef4ab055f8ac0e30891ab1d3c25bf6e4fb6791ce26ce8889'
const bankLimitBytes = 5 * 1024 * 1024
const form = z.enum(['A', 'B'])
const optionId = z.enum(['A', 'B', 'C', 'D'])
const common = z.object({
  id: z.string().max(80),
  form,
  band: developmentBand,
  stem: z.string(),
  key: optionId,
})
const arithmetic = common.extend({
  task: z.enum(['M01', 'M02']),
  stage: z.enum(['PRACTICE', 'CALIBRATE', 'TASK']),
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  stimulus: z.object({ difficulty: z.number().int() }).strict(),
  options: z.array(z.object({ id: optionId, value: z.number().int() }).strict()).length(4),
}).strict()
const association = common.extend({
  task: z.enum(['M03', 'M04']),
  stage: z.enum(['PRACTICE', 'FORMAL']),
  listIndex: z.number().int().nonnegative(),
  stimulus: z.object({ cue: z.string(), studyTarget: z.string() }).strict(),
  options: z.array(z.object({ id: optionId, value: z.string() }).strict()).length(4),
}).strict()

const archive = z.object({
  schemaVersion: z.literal(1),
  banks: z.object({
    M01: z.array(arithmetic).length(1080),
    M02: z.array(arithmetic).length(1080),
    M03: z.array(association).length(192),
    M04: z.array(association).length(192),
  }),
})
export type ArithmeticItem = z.infer<typeof arithmetic>
export type AssociationItem = z.infer<typeof association>
export type LearningItem = ArithmeticItem | AssociationItem
export type LearningTask = LearningItem['task']
export type LearningOptions = LearningItem['options']
export type LearningBand = LearningItem['band']
export type LearningForm = LearningItem['form']
export type OptionId = LearningItem['key']

export class LearningProtocolError extends Error {
  constructor(public readonly code: 'MATERIAL_UNAVAILABLE' | 'REFERENCE_MISMATCH' | 'PROTOCOL_DEVIATION' | 'RESTART_REQUIRED') {
    super(code)
  }
}

/** Only the bound private backend input may be used. Missing or altered data cannot fall back to a different form. */
export function loadPrivateLearningMaterials(path: string) {
  let bytes: Buffer
  try {
    const stats = statSync(path)
    if (!stats.isFile() || stats.size > bankLimitBytes) throw new LearningProtocolError('MATERIAL_UNAVAILABLE')
    bytes = readFileSync(path)
  } catch {
    throw new LearningProtocolError('MATERIAL_UNAVAILABLE')
  }
  if (bytes.length > bankLimitBytes || createHash('sha256').update(bytes).digest('hex') !== PRIVATE_STUDENT_BANK_SHA256)
    throw new LearningProtocolError('REFERENCE_MISMATCH')
  const parsed = archive.parse(JSON.parse(bytes.toString('utf8')))
  const ids = new Set<string>()
  for (const [task, items] of Object.entries(parsed.banks)) {
    for (const item of items) {
      const prefix = `${task}-${item.form}-${item.band}-${item.stage}-`
      if (item.task !== task || !item.id.startsWith(prefix) || ids.has(item.id)
        || new Set(item.options.map(option => option.id)).size !== 4 || !item.options.some(option => option.id === item.key)) {
        throw new LearningProtocolError('REFERENCE_MISMATCH')
      }
      ids.add(item.id)
    }
  }
  return retainImmutableCanonicalValue(parsed.banks)
}
export type PrivateLearningMaterials = ReturnType<typeof loadPrivateLearningMaterials>

export const confidenceLevels = [0, 25, 50, 75, 100] as const

type ProjectionPhase = 'arithmetic' | 'study' | 'judgment' | 'recognition'
export function projectLearningStimulus(item: LearningItem, phase: ProjectionPhase) {
  if ('difficulty' in item) {
    if (phase !== 'arithmetic') throw new LearningProtocolError('PROTOCOL_DEVIATION')
    return { id: item.id, stem: item.stem, options: [...item.options] }
  }
  const cue = { id: item.id, cue: item.stimulus.cue }
  if (phase === 'study') return { ...cue, word: item.stimulus.studyTarget, durationMs: 4000 }
  if (phase === 'judgment') return { ...cue, confidenceLevels }
  if (phase === 'recognition') return { ...cue, options: [...item.options], timeoutMs: 20000 }
  throw new LearningProtocolError('PROTOCOL_DEVIATION')
}
