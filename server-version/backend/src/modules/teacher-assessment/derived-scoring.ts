import { z } from 'zod'
import { confidenceFacts, type ConfidencePair } from './confidence'
import type { ChoiceItem } from './bank.schema'
import type { FixedChoiceModule } from './release.manifest'

const conf = z.union([z.literal(25), z.literal(50), z.literal(75), z.literal(95)]).nullable().optional()
const raw = z.discriminatedUnion('status', [
  z.object({ itemId: z.string(), status: z.literal('ANSWERED'), optionId: z.string(), confidence: conf }).strict(),
  z.object({ itemId: z.string(), status: z.literal('DONT_KNOW'), confidence: conf }).strict(),
  z.object({ itemId: z.string(), status: z.literal('SKIPPED'), reason: z.literal('UNCERTAIN').optional() }).strict(),
  z.object({ itemId: z.string(), status: z.enum(['TECHNICAL_INVALID', 'NOT_REACHED']) }).strict(),
  z.object({ itemId: z.string(), status: z.literal('TIMEOUT'), origin: z.literal('IMPORT'),
    sourceDigest: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
])
type Response = z.infer<typeof raw>

function itemScore(item: ChoiceItem, response: Response | undefined) {
  if (response?.status === 'DONT_KNOW') return item.binary ? 0 : null
  if (response?.status !== 'ANSWERED') return null
  const selected = item.options.find(o => o.optionId === response.optionId)
  if (!selected) throw new Error('UNKNOWN_OPTION: ' + item.itemId)
  return selected.score
}

export function aggregateGroup(scores: readonly (number | null)[], maximum: 1 | 3) {
  let earned = 0, validCount = 0
  for (const score of scores) {
    if (score === null) continue
    if (!Number.isInteger(score) || score < 0 || score > maximum) throw new Error('INVALID_SCORE')
    earned += score
    validCount++
  }
  const assignedCount = scores.length
  const validMax = validCount * maximum
  const percent = validMax ? 100 * earned / validMax : null
  const displayable = assignedCount >= 5 && validCount >= Math.ceil(0.8 * assignedCount)
  return { assignedCount, validCount, earned: validMax ? earned : null, validMax: validMax || null, percent,
    coverage: assignedCount ? validCount / assignedCount : null, displayable, displayPercent: displayable ? percent : null,
    reason: assignedCount < 5 ? 'TOO_FEW_ASSIGNED_ITEMS' : displayable ? 'DESCRIPTIVE_ONLY' : 'INSUFFICIENT_COVERAGE' }
}

// Takes normalized, server-owned observations for one frozen module. Unobserved assigned items stay in N.
export function deriveChoiceFacts(module: FixedChoiceModule, observations: readonly unknown[]) {
  const byId = new Map<string, Response>()
  const assigned = new Set(module.items.map(item => item.itemId))
  for (const observation of observations) {
    const response = raw.parse(observation)
    if (!assigned.has(response.itemId) || byId.has(response.itemId)) throw new Error('INVALID_ITEM_MEMBERSHIP: ' + response.itemId)
    byId.set(response.itemId, response)
  }
  const pairs: ConfidencePair[] = []
  const results = module.items.map(item => {
    const response = byId.get(item.itemId)
    if (module.scenario === 'A' && !item.binary && response?.status === 'DONT_KNOW') throw new Error('STATUS_NOT_ALLOWED_FOR_ITEM_TYPE')
    const score = itemScore(item, response)
    if (response && 'confidence' in response && response.confidence != null) {
      if (!item.confidencePrompt) throw new Error('UNEXPECTED_CONFIDENCE: ' + item.itemId)
      // Scenario A does not collect confidence after an explicit unknown. Reject ambiguous imported pairs.
      if (module.scenario === 'A' && response.status === 'DONT_KNOW') throw new Error('UNEXPECTED_CONFIDENCE: ' + item.itemId)
      if (score !== null && (module.scenario === 'B' || response.status === 'ANSWERED')) {
        pairs.push({ probability: response.confidence / 100, outcome: score })
      }
    }
    return { itemId: item.itemId, status: response?.status ?? 'NOT_REACHED', score, maximum: item.maxScore,
      ...(response?.status === 'SKIPPED' && response.reason ? { reason: response.reason } : {}) }
  })
  const groups = ([1, 3] as const).flatMap(max => {
    const group = results.filter(row => row.maximum === max)
    return group.length ? [{ kind: max === 1 ? 'OBJECTIVE_BINARY' : 'SJT_PARTIAL', ...aggregateGroup(group.map(row => row.score), max) }] : []
  })
  return { results, groups, confidence: confidenceFacts(pairs) }
}
