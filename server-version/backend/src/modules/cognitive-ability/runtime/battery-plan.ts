import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import {
  cognitiveAbilityAgeBands, cognitiveAbilityDomains, cognitiveAbilityProductIds, cognitiveAbilityProducts,
  type CognitiveAbilityDomain, type CognitiveAbilityTaskId,
} from '../contract/manifest'

export const cognitiveAbilityPlanSelection = z.object({
  productId: z.enum(cognitiveAbilityProductIds),
  ageBand: z.enum(cognitiveAbilityAgeBands),
  variant: z.enum(['preschool', 'core', 'short', 'extended', 'choice', 'construct', 'high_range']),
  form: z.enum(['A', 'B']),
}).strict()

export type CognitiveAbilityPlanSelection = z.infer<typeof cognitiveAbilityPlanSelection>
type BatterySlot = {
  slotKey: string
  domain: CognitiveAbilityDomain | null
  taskIds: readonly CognitiveAbilityTaskId[]
  formalCount: number | null
}

export function selectCognitiveAbilityBattery(input: unknown) {
  const selection = cognitiveAbilityPlanSelection.parse(input)
  const { productId, ageBand, variant } = selection
  const product = cognitiveAbilityProducts[productId]
  const slots: BatterySlot[] = []
  const add = (tasks: readonly CognitiveAbilityTaskId[], domain: CognitiveAbilityDomain | null, formalCount: number | null = null) => {
    slots.push({ slotKey: tasks.join('-'), taskIds: tasks, domain, formalCount })
  }
  if (productId === 'ECAB') {
    const plan = cognitiveAbilityProducts.ECAB
    const adult = ageBand === 'A5' || ageBand === 'A6' || ageBand === 'A7'
    if (ageBand === 'A0' && variant === 'preschool') {
      for (const task of plan.preschool) add([task], null, task === 'T07' ? 8 : null)
    } else if (ageBand !== 'A0' && variant === 'core') {
      const core = adult ? plan.adultCore : plan.childCore
      for (const domain of cognitiveAbilityDomains) {
        for (const tasks of core[domain]) {
          const matrixLength = ageBand === 'A1' ? 12 : ageBand === 'A2' || ageBand === 'A3' ? 18 : 24
          add(tasks, domain, tasks[0] === 'T07' ? matrixLength : null)
        }
      }
    } else if (ageBand !== 'A0' && variant === 'short') {
      for (const task of adult ? plan.adultShort : plan.childShort) {
        add([task], null, task === 'T07' ? (ageBand === 'A1' ? 12 : ageBand === 'A2' || ageBand === 'A3' ? 18 : 24) : null)
      }
    } else if (ageBand !== 'A0' && variant === 'extended') {
      const tasks = adult ? new Set([...plan.extension, ...plan.adultVisualExtension]) : plan.extension
      for (const task of tasks) add([task], null)
    }
  } else {
    const plan = cognitiveAbilityProducts.ENMR
    if (variant === 'choice') add(['R01'], null, plan.fixedFormLengths[ageBand])
    if (variant === 'construct') add(['R02'], null, ageBand === 'A0' || ageBand === 'A1' ? 12 : 18)
    if (variant === 'high_range' && ageBand !== 'A0') add(['R01'], null, plan.highRangeLength)
  }
  if (!slots.length) throw new Error('BATTERY_VARIANT_UNAVAILABLE')
  const body = {
    schemaVersion: 1 as const,
    ...selection,
    batteryVersion: product.batteryVersion,
    title: product.name,
    initialStatus: product.initialStatus,
    referenceMode: 'none' as const,
    slots,
  }
  return retainImmutableCanonicalValue({ ...body, blueprintHash: canonicalHash(body) })
}
