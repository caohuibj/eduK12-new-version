import { expect, it } from 'vitest'
import { selectCognitiveAbilityBattery } from '../../modules/cognitive-ability/runtime/battery-plan'

it('defines ten core slots with age-specific auditory working memory', () => {
  const child = selectCognitiveAbilityBattery({ productId: 'ECAB', ageBand: 'A3', variant: 'core', form: 'A' })
  const adult = selectCognitiveAbilityBattery({ productId: 'ECAB', ageBand: 'A5', variant: 'core', form: 'A' })
  expect(child.slots).toHaveLength(10)
  expect(adult.slots).toHaveLength(10)
  expect(child.slots.filter(slot => slot.domain === 'Gwm').map(slot => slot.taskIds)).toEqual([['T12', 'T13'], ['T17']])
  expect(adult.slots.filter(slot => slot.domain === 'Gwm').map(slot => slot.taskIds)).toEqual([['T14'], ['T16']])
  expect(child.blueprintHash).not.toBe(adult.blueprintHash)
})

it('limits preschool to the exploratory form and keeps ENMR construction independent', () => {
  expect(() => selectCognitiveAbilityBattery({ productId: 'ECAB', ageBand: 'A0', variant: 'core', form: 'A' }))
    .toThrow('BATTERY_VARIANT_UNAVAILABLE')
  const preschool = selectCognitiveAbilityBattery({ productId: 'ECAB', ageBand: 'A0', variant: 'preschool', form: 'B' })
  expect(preschool.slots.flatMap(slot => slot.taskIds)).toEqual(['T05', 'T07', 'T12', 'T17', 'T02'])
  expect(preschool.referenceMode).toBe('none')
  expect(selectCognitiveAbilityBattery({ productId: 'ENMR', ageBand: 'A3', variant: 'choice', form: 'A' }).slots)
    .toEqual([{ slotKey: 'R01', domain: null, taskIds: ['R01'], formalCount: 24 }])
  expect(selectCognitiveAbilityBattery({ productId: 'ENMR', ageBand: 'A3', variant: 'construct', form: 'A' }).slots)
    .toEqual([{ slotKey: 'R02', domain: null, taskIds: ['R02'], formalCount: 18 }])
})
