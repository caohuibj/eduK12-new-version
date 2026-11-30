import { describe, expect, it } from 'vitest'
import { loadMathLearningBank } from '../../modules/math-learning-support/learning-materials'
import { advanceMathChallenge } from '../../modules/math-learning-support/challenge-steps'
import { calibrateMathChallenge, scoreMathChallenge } from '../../modules/math-learning-support/challenge-scoring'

const suite = process.env.MATH_SUPPORT_PRIVATE_BANK_DIRECTORY ? describe : describe.skip
const material = () => {
  const row = loadMathLearningBank().get('ml_math_p1_a_challenge')
  if (row?.test_type !== 'ml_math_challenge') throw new Error('Wrong fixture material')
  return row
}

suite('school math challenge pilot', () => {
  it('publishes an offer only after valid calibration and preserves a choice without an execution answer', () => {
    const source = material()
    let now = 1_000
    let state = advanceMathChallenge(source, 'binding', { type: 'start' }, undefined, now)
    function step(command: Record<string, unknown>) {
      state = advanceMathChallenge(source, 'binding', { type: 'commit', command }, state.state, now += 200)
      return state.view
    }
    step({ kind: 'practice' })
    for (const item of source.practice) {
      step({ kind: 'answer', itemId: item.item_id, optionKey: item.answer_key })
      step({ kind: 'next' })
    }
    step({ kind: 'beginFormal' })
    for (const [i, item] of source.calibration.entries()) {
      const answer = i === 5 || i === 6 || i === 7 ? item.options.find(option => option.key !== item.answer_key)!.key : item.answer_key
      step({ kind: 'answer', itemId: item.item_id, optionKey: answer })
    }
    const offer = step({ kind: 'next' })
    expect(offer).toMatchObject({ phase: 'mathChallengeOffer', choices: expect.arrayContaining([
      expect.objectContaining({ label: '练习A', tier: 1 }), expect.objectContaining({ label: '练习B', tier: 2 }),
    ]) })
    expect(JSON.stringify(offer)).not.toMatch(/"(itemId|answer_key|prompt)"/)
    const view = step({ kind: 'chooseOffer', round: 1, side: source.rounds[0].higher_side })
    expect(view).toMatchObject({ phase: 'mathChallengeItem', item: { itemId: source.execution_pool[2][0].item_id } })
    step({ kind: 'stop' })
    const scored = scoreMathChallenge(source, state.state.calibration, state.state.rounds)
    expect(scored).toMatchObject({ validChoices: 1, higherChoices: 1, challengeChoiceRate: null,
      higherExecution: { valid: 0, correct: 0, rate: null } })
    expect(state.state.rounds[0].answer?.outcome).toBe('INTERRUPTED')
  })

  it('withholds choice ratios when every calibration response is correct or one item is unavailable', () => {
    const source = material()
    const valid = source.calibration.map(item => ({ itemId: item.item_id, outcome: 'ANSWERED' as const,
      optionKey: item.answer_key, elapsedMs: 100 }))
    expect(calibrateMathChallenge(source, valid).status).toBe('NO_CALIBRATED_CONTRAST')
    expect(calibrateMathChallenge(source, valid.slice(0, -1)).status).toBe('CALIBRATION_INCOMPLETE')
    expect(scoreMathChallenge(source, valid, []).challengeChoiceRate).toBeNull()
  })
})
