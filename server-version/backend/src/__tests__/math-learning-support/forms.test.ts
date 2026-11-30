import { describe, expect, it } from 'vitest'
import { listMathSupportProfiles } from '../../modules/math-learning-support/catalog'
import { planMathSupportSlots } from '../../modules/math-learning-support/compile'
import {
  buildMathSupportFormSlot, mathSupportAdultOpportunity, normalizeMathSupportForm,
} from '../../modules/math-learning-support/form-materials'

describe('math support forms', () => {
  it('maps the eleven fixed source forms across the default protocols', () => {
    const tools = new Set<string>()
    for (const profile of listMathSupportProfiles()) {
      const plan = planMathSupportSlots(profile.band, {
        protocolKey: profile.protocolKey, form: profile.form, knowledgeStates: {},
        accommodations: { neutralReadAloud: false, inputMode: 'SELF' },
      })
      for (const slots of Object.values(plan.roles)) {
        for (const [position, entry] of slots.entries()) {
          if (entry.tool.kind !== 'FORM_SECTION') continue
          tools.add(entry.tool.id)
          const result = buildMathSupportFormSlot({ toolId: entry.tool.id, slotKey: entry.slotKey, band: entry.materialBand, position })
          expect(result.slot.section.items.length).toBeGreaterThan(0)
          expect(result.identity.definitionHash).toHaveLength(64)
        }
      }
    }
    expect(tools.size).toBe(11)
  })

  it('keeps topic display band-specific and rejects a stale hidden response', () => {
    const classForm = buildMathSupportFormSlot({ toolId: 'math_teacher_class_context', slotKey: 'class', band: 'K', position: 0 })
    const high = buildMathSupportFormSlot({ toolId: 'math_teacher_class_context', slotKey: 'class', band: 'H', position: 0 })
    const findTopics = (form: typeof high) => form.fields.find(field => field.sourceId === 'delivered_topics')!.question.options
    expect(findTopics(classForm)[0].label).toBe('点数与一一对应')
    expect(findTopics(classForm)).not.toEqual(findTopics(high))
    expect(classForm.identity.materialHash).not.toEqual(high.identity.materialHash)

    const form = buildMathSupportFormSlot({ toolId: 'math_student_session_reflection_zh_cn', slotKey: 'reflection', band: 'J', position: 6 })
    expect(() => normalizeMathSupportForm(form, new Map([
      ['reflection:session_similarity', { value: 'similar' }],
      ['reflection:context_difference', { value: ['other'], otherText: '今天换了地点' }],
    ]))).toThrow()
    const facts = normalizeMathSupportForm(form, new Map([
      ['reflection:session_similarity', { value: 'different' }],
      ['reflection:context_difference', { value: ['other'], otherText: '今天换了地点' }],
    ]))
    expect(facts.context_difference).toEqual({ value: ['other'], state: 'ANSWERED', otherText: '今天换了地点' })
  })

  it('keeps assisted responses distinct and uses adult opportunity without scoring', () => {
    const interview = buildMathSupportFormSlot({ toolId: 'math_student_k_supported_conversation_zh_cn', slotKey: 'conversation', band: 'K', position: 2 })
    const facts = normalizeMathSupportForm(interview, new Map([
      ['conversation:k-talk-01_child_verbatim', { value: '摆积木' }],
      ['conversation:k-talk-01_adult_observation', { value: '指着积木' }],
      ['conversation:k-talk-02_missing_reason', { value: 'declined' }],
    ]))
    expect(facts['K-TALK-01.child_verbatim'].value).toBe('摆积木')
    expect(facts['K-TALK-01.adult_observation'].value).toBe('指着积木')
    expect(facts['K-TALK-02.missing_reason'].value).toBe('declined')

    const parent = buildMathSupportFormSlot({ toolId: 'math_parent_context', slotKey: 'parent', band: 'K', position: 0 })
    const answer = (value: string) => normalizeMathSupportForm(parent, new Map([
      ['parent:caregiver_relationship', { value: 'parent' }],
      ['parent:observed_math_occasions', { value }],
    ]))
    expect(answer('zero').observed_math_occasions.value).toBe('ZERO')
    expect(mathSupportAdultOpportunity(parent.identity.toolKey, answer('zero'))).toBe('SKIPPED_NO_OPPORTUNITY')
    expect(mathSupportAdultOpportunity(parent.identity.toolKey, answer('one'))).toBe('CONTEXT_LIMITED')
    expect(mathSupportAdultOpportunity(parent.identity.toolKey, answer('five_plus'))).toBe('OBSERVED')
  })
})
