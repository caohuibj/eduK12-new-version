import { z } from 'zod'
import { retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import { developmentBand } from '../plans'
import { readFrozenStudentBank, StudentDevelopmentProtocolError } from '../private-bank'

export const specialtyChoice = z.enum(['A', 'B', 'C', 'D'])
export const dynamicDomain = z.enum(['S', 'N'])
export type DynamicDomain = z.infer<typeof dynamicDomain>
export const dynamicStages = ['PRE', 'DEMO', 'GUIDED', 'NEAR', 'FAR', 'DELAY'] as const
export type DynamicStage = typeof dynamicStages[number]
const band = developmentBand
const form = z.enum(['A', 'B'])
const boundedText = z.string().min(1).max(2500)
const common = z.object({ band, form, id: z.string().min(1).max(80), stem: boundedText })
const numberRule = z.number().int().min(0).max(6)
const token = z.number().int().min(0).max(4)
const symbolTuple = z.tuple([token, token, token])
const numberTuple = z.tuple([numberRule, numberRule])
const result = z.union([symbolTuple, numberRule])
const example = z.object({ input: z.union([symbolTuple, numberTuple]), output: result }).strict()
const dynamicStimulus = z.object({
  domain: dynamicDomain, input: z.union([symbolTuple, numberTuple]),
  representation: z.enum(['tokens', 'labels', 'machine', 'clock7']), mapping: z.array(boundedText).length(5).optional(),
  examples: z.array(example).min(2).max(3), hints: z.array(boundedText).length(3),
  applications: z.literal(2).optional(),
}).strict()
const dynamic = common.extend({
  task: z.literal('G04'), domain: dynamicDomain, representation: dynamicStimulus.shape.representation,
  stage: z.enum(['PRE_S', 'DEMO_S', 'GUIDED_S', 'NEAR_S', 'FAR_S', 'DELAY_S', 'PRE_N', 'DEMO_N', 'GUIDED_N', 'NEAR_N', 'FAR_N', 'DELAY_N']),
  stimulus: dynamicStimulus, options: z.array(z.object({ id: specialtyChoice, value: result }).strict()).length(4), key: specialtyChoice,
}).strict()

const binaryLevel = z.union([z.literal(0), z.literal(1)])
const group = z.tuple([binaryLevel, binaryLevel, binaryLevel])
const scienceDesign = common.extend({
  task: z.literal('G06'), domain: z.literal('design'), stage: z.literal('DESIGN'), key: specialtyChoice,
  stimulus: z.object({ factors: z.array(boundedText).length(3), levels: z.array(boundedText).length(2), outcome: boundedText }).strict(),
  options: z.array(z.object({ id: specialtyChoice, value: z.tuple([group, group]) }).strict()).length(4),
}).strict()
const scienceEvidence = common.extend({
  task: z.literal('G06'), domain: z.literal('evidence'), stage: z.literal('EVIDENCE'), key: specialtyChoice,
  stimulus: z.object({ factor: boundedText, means: z.tuple([z.number().finite(), z.number().finite()]),
    n: z.tuple([z.number().int().positive(), z.number().int().positive()]) }).strict(),
  options: z.array(z.object({ id: specialtyChoice, value: boundedText }).strict()).length(4),
}).strict()

const math = common.extend({
  task: z.literal('G05'), stage: z.literal('FORMAL'),
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]), rubricType: boundedText,
  stimulus: z.object({ answerFormat: boundedText, maxChars: z.literal(1500) }).strict(),
  key: z.object({ result: z.union([z.number().finite(), boundedText]), general: boundedText.optional(),
    rubric: z.array(boundedText).length(4) }).strict(),
}).strict()
const divergence = common.extend({
  task: z.literal('G07'), stage: z.literal('DIVERGE'), rubricType: z.literal('ideaCoding'),
  stimulus: z.object({ timeSec: z.literal(120), maxIdeas: z.literal(12), maxCharsPerIdea: z.literal(120) }).strict(),
}).strict()
const revision = common.extend({
  task: z.literal('G07'), stage: z.literal('REVISE'), rubricType: z.literal('revision4'),
  stimulus: z.object({ timeSec: z.literal(240), maxChars: z.literal(1000) }).strict(),
}).strict()
const design = common.extend({
  task: z.literal('G07'), stage: z.literal('DESIGN'), rubricType: z.literal('design4'),
  stimulus: z.object({ timeSec: z.literal(360), maxChars: z.literal(1500) }).strict(),
}).strict()

const archive = z.object({
  schemaVersion: z.literal(1), banks: z.object({
    G04: z.array(dynamic).length(360), G05: z.array(math).length(36),
    G06: z.array(z.discriminatedUnion('stage', [scienceDesign, scienceEvidence])).length(216),
    G07: z.array(z.discriminatedUnion('stage', [divergence, revision, design])).length(54),
  }),
})
export type SpecialtyBank = z.infer<typeof archive>['banks']
export type DynamicItem = SpecialtyBank['G04'][number]
export type ScienceItem = SpecialtyBank['G06'][number]
export type WorkItem = SpecialtyBank['G05'][number] | SpecialtyBank['G07'][number]

const bindingFailure = (): never => { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }
export const itemOrdinal = (id: string) => Number(id.slice(id.lastIndexOf('-') + 1))
export const stageOf = (item: DynamicItem) => item.stage.slice(0, -2) as DynamicStage

function dynamicAnswer(item: DynamicItem, input: DynamicItem['stimulus']['input'], applications: number) {
  if (item.domain === 'S') {
    const apply = ([a, b, c]: [number, number, number]): [number, number, number] => [b, (a + c) % 5, a]
    if (input.length !== 3 || input.some(value => value > 4)) return bindingFailure()
    const first = apply(input)
    return applications === 2 ? apply(first) : first
  }
  if (input.length !== 2) return bindingFailure()
  const [a, b] = input
  const offset = item.form === 'A' ? 1 : 3
  const first = (2 * a + b + offset) % 7
  return applications === 2 ? (2 * first + b + offset) % 7 : first
}

function auditDynamic(item: DynamicItem) {
  const { domain, representation, stimulus, stage } = item
  const symbol = domain === 'S'
  const guidedApp = stageOf(item) === 'FAR' ? 2 : 1
  if (!stage.endsWith('_' + domain) || stimulus.domain !== domain || stimulus.representation !== representation
    || (symbol ? !stimulus.mapping || !['tokens', 'labels'].includes(representation)
      : stimulus.mapping !== undefined || !['clock7', 'machine'].includes(representation))
    || (stimulus.applications ?? 1) !== guidedApp || item.options.some(option => Array.isArray(option.value) !== symbol)) return bindingFailure()
  for (const ex of stimulus.examples) {
    if (JSON.stringify(dynamicAnswer(item, ex.input, 1)) !== JSON.stringify(ex.output)) return bindingFailure()
  }
  const correct = JSON.stringify(dynamicAnswer(item, stimulus.input, guidedApp))
  const matches = item.options.filter(option => JSON.stringify(option.value) === correct)
  if (matches.length !== 1 || matches[0].id !== item.key || new Set(item.options.map(option => JSON.stringify(option.value))).size !== 4)
    return bindingFailure()
}

function auditScience(item: ScienceItem) {
  if (item.stage === 'DESIGN') {
    const target = item.stimulus.factors.findIndex(factor => item.stem.startsWith('要检验' + factor + '是否'))
    const matches = item.options.filter(option => {
      const [a, b] = option.value
      const changes = a.flatMap((level, i) => level !== b[i] ? [i] : [])
      return changes.length === 1 && changes[0] === target
    })
    if (target < 0 || matches.length !== 1 || matches[0].id !== item.key) return bindingFailure()
  }
  // Evidence statements retain their frozen semantic judgement. The displayed means and n are independently bound.
  if (new Set(item.options.map(option => JSON.stringify(option.value))).size !== 4) return bindingFailure()
}

export function loadSpecialtyBank(path: string): SpecialtyBank {
  const loaded = archive.safeParse(readFrozenStudentBank(path))
  if (!loaded.success) return bindingFailure()
  const bank = loaded.data.banks
  const ids = new Set<string>()
  for (const item of Object.values(bank).flat()) {
    const prefix = [item.task, item.form, item.band, item.stage].join('-') + '-'
    if (ids.has(item.id) || !item.id.startsWith(prefix) || !/^\d{3}$/.test(item.id.slice(prefix.length))) return bindingFailure()
    ids.add(item.id)
    if ('options' in item && (new Set(item.options.map(option => option.id)).size !== 4
      || !item.options.some(option => option.id === item.key))) return bindingFailure()
    if (item.task === 'G04') auditDynamic(item)
    if (item.task === 'G06') auditScience(item)
  }
  return retainImmutableCanonicalValue(bank)
}

let binding: { path: string; bank: SpecialtyBank } | undefined
export function boundSpecialtyBank(): SpecialtyBank {
  const path = process.env.STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH
  if (!path) throw new StudentDevelopmentProtocolError('MATERIAL_UNAVAILABLE')
  if (path !== binding?.path) binding = { path, bank: loadSpecialtyBank(path) }
  return binding.bank
}

/** DELAY has the standard legend, with no prior examples, demonstrations or hints. */
export function projectDynamicItem(item: DynamicItem) {
  const { id, stem, domain, representation, options, stimulus } = item
  return { id, stem, domain, representation, options, input: stimulus.input, mapping: stimulus.mapping,
    applications: stimulus.applications ?? 1, ...(stageOf(item) === 'PRE' ? { examples: stimulus.examples } : {}) }
}

export function projectScienceItem({ id, stem, stage, options, stimulus }: ScienceItem) {
  return { id, stem, stage, options, stimulus }
}

export function projectWorkItem(item: WorkItem) {
  const { id, stem, task, stage, stimulus } = item
  return { id, stem, task, stage, stimulus }
}
