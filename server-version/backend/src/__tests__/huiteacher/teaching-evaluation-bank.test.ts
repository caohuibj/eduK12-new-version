import { describe, expect, it } from 'vitest'
import { listTeachingEvaluationForms } from '../../modules/teaching-evaluation/bank'
import { validateFormDefinition } from '../../modules/assessment-core/form/definition'
import items from '../../modules/teaching-evaluation/items.json'

describe('CTQI 候选卷', () => {
  it('按开课清单、角色与题块选题，每个指标覆盖正确的槽位', () => {
    const seen = new Set<string>()
    const groups = new Set<string>()
    const used = new Set<string>()
    const byId = new Map(items.map(item => [item.id, item]))
    for (const { toolKey, role, definition, reference } of listTeachingEvaluationForms()) {
      if (seen.has(toolKey)) throw Error('重复题本 ' + toolKey)
      seen.add(toolKey)
      groups.add([role, reference.grade, reference.subject].join('/'))
      const { presentedItemIds: ids, candidatePoolItemIds: pool } = reference
      const expectedPerIndicator = role === 'STUDENT' ? (reference.grade <= 4 ? 1 : 2) : 3
      const status = (ok: boolean) => { if (!ok) throw Error('题本结构错误 ' + toolKey) }
      status(new Set(pool).size === 48 && new Set(ids).size === expectedPerIndicator * 16)
      status(pool.filter(id => id.startsWith('SUB-')).length === (reference.subject === 'GEN' ? 0 : 6))
      const counts = new Map<string, number>()
      const questions = definition.pages.flatMap(page => page.questions)
      for (const [i, id] of ids.entries()) {
        used.add(id)
        const item = byId.get(id)!
        const [indicator, suffix] = item.slot.split('-')
        counts.set(indicator, (counts.get(indicator) ?? 0) + 1)
        status(pool.includes(id) && item.bands.includes(reference.band))
        status(reference.block === 'full' || reference.block.includes(suffix.toLowerCase()))
        status(questions[i].itemKey === id.toLowerCase() && !questions[i].required)
        status(questions[i].options.some(option => option.optionKey === 'u') &&
               questions[i].options.some(option => option.optionKey === 'na'))
        if (role === 'EXPERT' || role === 'PEER') {
          status(item.levels.length === 4 && item.levels.every((value, n) => questions[i].options[n].label.includes(value)))
        }
      }
      status(counts.size === 16 && [...counts.values()].every(n => n === expectedPerIndicator))
      if (role === 'STUDENT') status(questions.length === ids.length)
      else status(questions[questions.length - 1].type === 'LONG_TEXT' && !questions[questions.length - 1].required)
      if (reference.grade === 5 && reference.subject === 'MAT') {
        expect(validateFormDefinition(definition, { forPreview: true }).issues).toEqual([])
      }
    }
    expect(groups.size).toBe(596)
    expect(seen.size).toBe(894)
    expect(used.size).toBe(990)
    expect(seen.has('ctqi_t_g07_phy_full')).toBe(false)
    expect(seen.has('ctqi_t_g08_phy_full')).toBe(true)
    expect(seen.has('ctqi_s_g02_eng_a')).toBe(false)
  })
})
