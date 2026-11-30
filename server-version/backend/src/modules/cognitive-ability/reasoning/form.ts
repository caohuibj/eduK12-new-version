import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import {
  parseFrozenCognitiveAbilityBinding,
  type FrozenCognitiveAbilityBinding,
} from '../contract/freeze'
import { cognitiveAbilityAgeBands, type CognitiveAbilityAgeBand } from '../contract/manifest'
import {
  projectReasoningItem, reasoningTaskIdSchema, validateReasoningItem, type ReasoningItem, type ReasoningTaskId,
} from './items'

type FormSize = number | null | readonly [minimum: number, maximum: number]
interface FormBlueprint {
  formal: FormSize
  candidateFloor: number
  timing: 'UNTIMED' | 'SOFT_LIMIT'
  assessor: 'EXAMINER' | 'SELF_OR_EXAMINER'
}

export function reasoningBlueprint(taskId: ReasoningTaskId, age: CognitiveAbilityAgeBand): FormBlueprint | null {
  const open = { candidateFloor: 40, timing: 'UNTIMED', assessor: 'EXAMINER' } as const
  const visual = { candidateFloor: 60, timing: 'UNTIMED', assessor: 'SELF_OR_EXAMINER' } as const
  const preschool = age === 'A0'
  const firstSchoolYears = age === 'A1'
  switch (taskId) {
    case 'T01':
      return { ...open, formal: preschool ? 8 : 18 }
    case 'T02':
      return { ...open, formal: preschool ? null : 18 }
    case 'T03':
      return preschool ? null : { ...open, formal: 18 }
    case 'T04':
      return preschool ? null : { ...open, formal: [12, 18] }
    case 'T05':
      return { ...visual, formal: preschool ? 6 : firstSchoolYears ? 12 : 16 }
    case 'T06':
    case 'T08':
      return { ...visual, formal: preschool ? 8 : firstSchoolYears ? 12 : 20 }
    case 'T07':
      return { ...visual, formal: preschool ? [8, 12] : firstSchoolYears ? 12 : age === 'A2' || age === 'A3' ? 18 : 24 }
    case 'T09':
      return { ...visual, formal: 18 }
    case 'T10':
      return preschool ? null : { ...open, formal: 18, timing: 'SOFT_LIMIT' }
    case 'T11':
      return preschool ? null : { ...visual, formal: 18 }
  }
}

const stableKey = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/)
const sourceFields = z.object({
  templateId: stableKey,
  use: z.enum(['PRACTICE', 'FORMAL']),
  approvedAges: z.array(z.enum(cognitiveAbilityAgeBands)).min(1).max(8),
  item: z.unknown(),
}).strict()

type Source = z.infer<typeof sourceFields>
type BankEntry = Omit<Source, 'item'> & { item: ReasoningItem }
export type CompiledReasoningBank = { bankHash: string; entries: readonly BankEntry[] }

export function compileReasoningBank(source: readonly unknown[]): CompiledReasoningBank {
  if (!source.length || source.length > 4096) throw new Error('Invalid reasoning bank size')
  const entries = source.map(raw => {
    const { item, approvedAges, ...metadata } = sourceFields.parse(raw)
    const validated = validateReasoningItem(item)
    if (!stableKey.safeParse(validated.itemId).success || new Set(approvedAges).size !== approvedAges.length
      || approvedAges.some(age => !reasoningBlueprint(validated.taskId, age)))
      throw new Error('Invalid reasoning bank item identity or age bands')
    if (validated.taskId === 'T02' && approvedAges.some(age => (age === 'A0') !== validated.category.startsWith('picture-'))) {
      throw new Error('Preschool vocabulary uses independent picture forms')
    }
    if (validated.taskId === 'T01' && approvedAges.includes('A0') && validated.category === 'abstract')
      throw new Error('Preschool concept abstraction uses objects and functions')
    if (validated.taskId === 'T05' && approvedAges.includes('A0') && validated.size !== 2)
      throw new Error('Preschool construction uses a two-by-two grid')
    if (validated.taskId === 'T06' && approvedAges.includes('A0') && validated.selectCount !== 2)
      throw new Error('Preschool assembly uses two parts')
    return { ...metadata, approvedAges: [...approvedAges].sort(), item: validated }
  }).sort((left, right) => left.item.itemId < right.item.itemId ? -1 : left.item.itemId > right.item.itemId ? 1 : 0)
  if (new Set(entries.map(entry => entry.item.itemId)).size !== entries.length) throw new Error('Duplicate reasoning bank item')
  return retainImmutableCanonicalValue({ bankHash: canonicalHash(entries), entries })
}

/** Bind only after the common release, consent, and grant checks have succeeded. */
export function bindReasoningForm(raw: unknown, bank: CompiledReasoningBank) {
  const binding = parseFrozenCognitiveAbilityBinding(raw)
  if (!binding || binding.productId !== 'ECAB' || bank.bankHash !== binding.bankVersion.sha256)
    throw new Error('Reasoning bank does not match the frozen binding')
  const taskId = reasoningTaskIdSchema.parse(binding.taskId)
  const profile = reasoningBlueprint(taskId, binding.ageBand)
  if (!profile || (profile.assessor === 'EXAMINER' && binding.assessorMode === 'SELF'))
    throw new Error('Reasoning form and administration mode do not match the blueprint')
  const byId = new Map(bank.entries.map(entry => [entry.item.itemId, entry]))
  const resolve = (id: string, use: Source['use']) => {
    const entry = byId.get(id)
    if (!entry || entry.item.taskId !== taskId || entry.use !== use || !entry.approvedAges.includes(binding.ageBand))
      throw new Error('Reasoning item is absent or incompatible with its assignment')
    return entry
  }
  const formal = binding.permutation.map(index => resolve(binding.itemIds[index], 'FORMAL'))
  const practice = binding.practiceItemIds.map(id => resolve(id, 'PRACTICE'))
  const [minimum, maximum] = typeof profile.formal === 'number' ? [profile.formal, profile.formal] : profile.formal ?? [1, 1024]
  if (practice.length < 2 || formal.length < minimum || formal.length > maximum
    || practice.some(entry => formal.some(item => item.templateId === entry.templateId))) {
    throw new Error('Reasoning form count or practice isolation does not match the blueprint')
  }
  const permutations = new Map(binding.optionsPermutation.map(row => [row.itemId, row]))
  const formalViews = formal.map(entry => projectBoundReasoningItem(entry.item, permutations.get(entry.item.itemId)))
  const practiceViews = practice.map(entry => projectBoundReasoningItem(entry.item, permutations.get(entry.item.itemId)))
  return { binding, taskId, items: formal.map(entry => entry.item), formalViews, practiceViews }
}

type Order = FrozenCognitiveAbilityBinding['optionsPermutation'][number]

function orderedOptions<T extends { id: string }>(options: readonly T[], order: Order | undefined) {
  if (!order) return options
  if (options.length !== order.optionIds.length || options.some(option => !order.optionIds.includes(option.id)))
    throw new Error('Reasoning option order does not match the frozen item')
  const byId = new Map(options.map(option => [option.id, option]))
  return order.permutation.map(index => byId.get(order.optionIds[index])!)
}

function projectBoundReasoningItem(item: ReasoningItem, order: Order | undefined) {
  const view = projectReasoningItem(item)
  if (!order) return view
  switch (item.taskId) {
    case 'T05': return { ...view, tiles: orderedOptions(item.tiles, order) }
    case 'T06': return { ...view, parts: orderedOptions(item.parts, order) }
    case 'T07': return { ...view, options: orderedOptions(item.options, order) }
    case 'T08': return { ...view, options: orderedOptions(item.options, order) }
    case 'T09': {
      const ordered = orderedOptions(item.rows.flat(), order)
      const rows = item.rows.map(row => ordered.filter(option => row.some(candidate => candidate.id === option.id))
        .map(({ id, assetId }) => ({ id, assetId })))
      return { ...view, rows }
    }
    case 'T11':
      if (item.question.kind === 'SELECT_TRUE') return {
        ...view, question: { kind: item.question.kind, options: orderedOptions(item.question.options, order) },
      }
      break
  }
  throw new Error('Unexpected option permutation for this reasoning task')
}
