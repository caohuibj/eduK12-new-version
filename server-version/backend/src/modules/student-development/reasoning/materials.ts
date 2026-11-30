import { z } from 'zod'
import { retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import { developmentBand } from '../plans'
import { readFrozenStudentBank, StudentDevelopmentProtocolError } from '../private-bank'
import { auditReasoningMaterial } from './material-audit'

const optionId = z.enum(['A', 'B', 'C', 'D'])
const feature = z.number().int().min(0).max(2)
const tile = z.tuple([feature, feature, feature, feature])
const grid = z.array(z.array(tile.nullable()).length(3)).length(3)
const coordinate = z.tuple([z.number().int(), z.number().int(), z.number().int()])
const voxels = z.array(coordinate).min(1).max(48)
const actor = z.string().min(1).max(32)
const rule = z.object({ type: z.enum(['before', 'immediateBefore', 'adjacent', 'notAdjacent']), x: actor, y: actor }).strict()

const common = z.object({
  id: z.string().max(80),
  band: developmentBand,
  form: z.enum(['A', 'B']),
  stage: z.enum(['FORMAL', 'PRACTICE']),
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  stem: z.string(),
  key: optionId,
})
const matrix = common.extend({
  task: z.literal('G01'),
  stimulus: z.object({ cells: grid, encoding: z.array(z.string()).length(4), ruleCoefficients: z.array(tile).length(4) }).strict(),
  options: z.array(z.object({ id: optionId, value: tile }).strict()).length(4),
}).strict()
const logic = common.extend({
  task: z.literal('G02'),
  stimulus: z.object({ actors: z.array(actor).min(4).max(6), constraints: z.array(rule).min(1).max(24) }).strict(),
  options: z.array(z.object({ id: optionId, value: z.array(actor).min(4).max(6) }).strict()).length(4),
}).strict()
const rotation = common.extend({
  task: z.literal('G03'),
  stimulus: z.object({
    voxels, axis: z.enum(['X', 'Y', 'Z']), quarterTurnsCCWRightHand: z.union([z.literal(1), z.literal(3)]), view: z.string(),
  }).strict(),
  options: z.array(z.object({ id: optionId, value: voxels }).strict()).length(4),
}).strict()

const archive = z.object({
  schemaVersion: z.literal(1),
  banks: z.object({
    G01: z.array(matrix).length(240),
    G02: z.array(logic).length(240),
    G03: z.array(rotation).length(240),
  }),
})
export type ReasoningMaterial = z.infer<typeof matrix> | z.infer<typeof logic> | z.infer<typeof rotation>
export type ReasoningTask = ReasoningMaterial['task']
export type ReasoningBand = ReasoningMaterial['band']
export type ReasoningForm = ReasoningMaterial['form']
export type ReasoningOptionId = ReasoningMaterial['key']
export type ReasoningBank = z.infer<typeof archive>['banks']

export function loadPrivateReasoningMaterials(file: string) {
  const content = archive.safeParse(readFrozenStudentBank(file))
  if (!content.success) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  const ids = new Set<string>()
  for (const item of Object.values(content.data.banks).flat()) {
    const prefix = [item.task, item.form, item.band, item.stage].join('-') + '-'
    if (!item.id.startsWith(prefix) || !/^\d{3}$/.test(item.id.slice(prefix.length)) || ids.has(item.id))
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    ids.add(item.id)
    auditReasoningMaterial(item)
  }
  return retainImmutableCanonicalValue(content.data.banks)
}

/** Return only the current item and its canonical alternatives to the renderer. */
export function projectReasoningItem(item: ReasoningMaterial) {
  const common = { id: item.id, title: item.stem, stage: item.stage }
  if (item.task === 'G01') return { ...common, task: item.task, cells: item.stimulus.cells, options: item.options, timeLimitMs: 60_000 }
  if (item.task === 'G02') return { ...common, task: item.task, actors: item.stimulus.actors, constraints: item.stimulus.constraints,
    options: item.options, timeLimitMs: 90_000 }
  return { ...common, task: item.task, voxels: item.stimulus.voxels, axis: item.stimulus.axis,
    quarterTurnsCCWRightHand: item.stimulus.quarterTurnsCCWRightHand, options: item.options, timeLimitMs: 90_000 }
}
