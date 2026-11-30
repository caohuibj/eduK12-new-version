import { describe, expect, it } from 'vitest'
import { loadMathLearningBank } from '../../modules/math-learning-support/learning-materials'
import { advanceMathReengagement, scoreMathReengagement } from '../../modules/math-learning-support/reengage-steps'
import { mathLearningConfigSchema, mathLearningMaterialSha256, mathLearningVersion } from '../../modules/math-learning-support/learning-identity'
import { bindMathLearningMaterial } from '../../modules/math-learning-support/learning-materials'

const suite = process.env.MATH_SUPPORT_PRIVATE_BANK_DIRECTORY ? describe : describe.skip
suite('private mathematics learning materials', () => {
  it('validates all forty exact configurations without exposing future item data', () => {
    const items = [...loadMathLearningBank().values()]
    expect(items).toHaveLength(40)
    for (const type of ['ml_math_challenge', 'ml_math_reengage', 'ml_math_monitor', 'ml_math_restudy'])
      expect(items.filter(row => row.test_type === type)).toHaveLength(10)
  })

  it('separates timeouts, actual errors, retry choices and valid retry responses', () => {
    const config = mathLearningConfigSchema.parse({ band: 'P1', form: 'A', materialDigest: mathLearningMaterialSha256,
      report: { reportVersion: mathLearningVersion, referenceMode: 'none' } })
    const { material, bindingHash } = bindMathLearningMaterial('ml_math_reengage', config)
    if (material.test_type !== 'ml_math_reengage') throw new Error('Wrong material')
    let now = 1_000
    let result = advanceMathReengagement(material, bindingHash, { type: 'start' }, undefined, now)
    function step(command: Record<string, unknown>, increment = 100) {
      now += increment
      result = advanceMathReengagement(material, bindingHash, { type: 'commit', command }, result.state, now)
      return result.view
    }
    step({ kind: 'practice' })
    for (const item of material.practice) {
      step({ kind: 'answer', itemId: item.item_id, optionKey: item.answer_key })
      step({ kind: 'next' })
    }
    const testView = step({ kind: 'beginFormal' })
    expect(testView).toMatchObject({ phase: 'mathReengageItem', index: 1, count: 6 })
    expect(JSON.stringify(testView)).not.toMatch(/answer_key|answer_text|rationale|hint/)
    const [first, second, third] = material.items
    step({ kind: 'answer', itemId: first.item_id, optionKey: first.answer_key }, material.maximum_item_ms)
    expect(result.state.trials[0].first.outcome).toBe('TIMEOUT')
    expect(result.view).toMatchObject({ step: 'feedback' })
    step({ kind: 'next' })
    const wrong = second.options.find(row => row.key !== second.answer_key)!
    expect(step({ kind: 'answer', itemId: second.item_id, optionKey: wrong.key })).toMatchObject({ phase: 'mathReengageDecision' })
    const hint = step({ kind: 'choose', itemId: second.item_id, selection: 'hint_retry' })
    expect(hint).toMatchObject({ hint: second.hint, retry: true })
    expect(JSON.stringify(hint)).not.toMatch(/answer_key|answer_text|rationale/)
    step({ kind: 'answer', itemId: second.item_id, optionKey: second.answer_key })
    step({ kind: 'next' })
    step({ kind: 'answer', itemId: third.item_id, optionKey: third.options.find(row => row.key !== third.answer_key)!.key })
    step({ kind: 'choose', itemId: third.item_id, selection: 'retry' })
    step({ kind: 'stop' })
    expect(result.state.trials[2].retry?.outcome).toBe('INTERRUPTED')
    expect(scoreMathReengagement(material, result.state.trials)).toMatchObject({
      firstValid: 2, firstCorrect: 0, errorOpportunities: 2, reengaged: 2, hintChosen: 1,
      validRetryResponses: 1, retryCorrect: 1, reengageRate: null, retryAccuracy: null,
    })
  })
})
