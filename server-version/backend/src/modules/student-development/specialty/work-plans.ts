import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import { StudentDevelopmentProtocolError } from '../private-bank'
import type { SpecialtyConfig } from './identity'
import { itemOrdinal, type SpecialtyBank, type WorkItem } from './materials'

type WorkConfig = Extract<SpecialtyConfig, { task: 'G05' | 'G07' }>
export const workResponse = z.union([
  z.object({ text: z.string().min(1).max(1500) }).strict(),
  z.object({ ideas: z.array(z.string().min(1).max(120)).min(1).max(12) }).strict(),
])
export type WorkResponse = z.infer<typeof workResponse>
const fail = (): never => { throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION') }

export function freezeWorkPlan(bank: SpecialtyBank, config: WorkConfig, seed: string) {
  if (!seed) return fail()
  const available: readonly WorkItem[] = bank[config.task].filter(item => item.band === config.band && item.form === config.form)
  const math = config.task === 'G05'
  const stages = math ? ['FORMAL'] : ['DIVERGE', 'REVISE', 'DESIGN']
  const availablePerStage = math ? 6 : 3
  const count = math ? 6 : config.mode === 'research' ? 3 : 2
  const itemsByStage = stages.map(stage => {
    const items = available.filter(item => item.stage === stage).sort((a, b) => itemOrdinal(a.id) - itemOrdinal(b.id))
    if (items.length !== availablePerStage || items.some((item, index) => itemOrdinal(item.id) !== index + 1)) return fail()
    return items.slice(0, count)
  })
  const items = Array.from({ length: count }, (_, i) => itemsByStage.map(stage => stage[i])).flat().map(item => ({
    itemId: item.id, stage: item.stage, timeMs: ('timeSec' in item.stimulus ? item.stimulus.timeSec : 360) * 1000,
  }))
  const data = { task: config.task, config, seed, items, maxMs: (math ? 40 : config.mode === 'research' ? 36 : 24) * 60_000 }
  return retainImmutableCanonicalValue({ ...data, planHash: canonicalHash(data) })
}

export function validateWorkResponse(item: WorkItem, record: unknown) {
  const parsed = workResponse.safeParse(record)
  if (!parsed.success) return fail()
  const response = parsed.data
  if (item.stage === 'DIVERGE') {
    if (!('ideas' in response) || response.ideas.some(text => !text.trim())) return fail()
  } else if (!('text' in response) || !response.text.trim() || response.text.length > item.stimulus.maxChars) return fail()
  return response
}
