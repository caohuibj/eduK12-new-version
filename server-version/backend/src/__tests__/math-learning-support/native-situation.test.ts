import { describe, expect, it } from 'vitest'
import { listMathSupportProfiles } from '../../modules/math-learning-support/catalog'
import { buildNativeMathSituationSlot, mathSupportSituationalFacts } from '../../modules/math-learning-support/native-situation'
import { runnerSituationRuntimeDefinition } from '../../modules/situational/situation-runtime-definition'
import { normalizeSituationalSubmission } from '../../modules/situational/situational-final-submit.service'
import { projectReachableSituationDefinitionForScoring } from '../../modules/situational/situation-trajectory'
import { scoreSituationalModel } from '../../modules/situational/situation-model-resolver'

const suite = process.env.MATH_SUPPORT_PRIVATE_BANK_DIRECTORY ? describe : describe.skip
suite('native School situation runtime', () => {
  it('prepares all twelve exact released-in-pilot role definitions and projects no answer keys', () => {
    for (const profile of listMathSupportProfiles().filter(profile => profile.form === 'A')) {
      for (const role of [profile.parent, profile.teacherClass]) {
        const key = role.optional![0]
        const slot = buildNativeMathSituationSlot({ toolId: key, slotKey: key, band: profile.band, position: 1 })
        const projected = runnerSituationRuntimeDefinition(slot.definition)
        const isParent = slot.definition.respondentType === 'PARENT'
        expect(projected.scenes).toHaveLength(isParent ? 3 : 4)
        expect(projected.scenes[isParent ? 0 : 1].channels.slice(0, 4)).toHaveLength(4)
        expect(JSON.stringify(projected)).not.toMatch(/expertKey|correct_option|rationale|structural_code/)
        if (isParent) {
          expect(slot.compiledRuntime.metricDefinitions).toEqual({})
          expect(slot.compiledRuntime.runtimeCapabilities.aggregateEligible).toBe(false)
        } else {
          expect(Object.keys(slot.compiledRuntime.metricDefinitions)).toEqual(['case_judgment'])
        }
      }
    }
  })

  it('persists all independent ratings and validates the conditional free text without producing a score', () => {
    const { band, parent } = listMathSupportProfiles()[0]
    const key = parent.optional![0]
    const slot = buildNativeMathSituationSlot({ toolId: key, slotKey: key, band, position: 1 })
    const answers = slot.definition.scenes.flatMap(scene => scene.channels.filter(channel => channel.responseType === 'SINGLE_CHOICE')
      .map(channel => ({ sceneKey: scene.sceneKey, channelKey: channel.channelKey, responseValue: 'rating_0' })))
    const first = slot.definition.scenes[0]
    const [secondChannel] = slot.definition.scenes[1].channels
    const explicitlyDeclined = answers.find(answer => answer.sceneKey === slot.definition.scenes[1].sceneKey
      && answer.channelKey === secondChannel.channelKey)!
    explicitlyDeclined.responseValue = 'declined'
    answers.push({ sceneKey: first.sceneKey, channelKey: 'other', responseValue: '我会先让孩子选一种方法。' })
    const accepted = normalizeSituationalSubmission(slot.definition, answers)
    const fact = mathSupportSituationalFacts(slot.mathSupportSituation!, accepted.responses)
    expect(fact.scenes[0]).toMatchObject({ mode: 'independent_rating', hasOther: true, otherWhenAllZero: true,
      ratings: Array.from({ length: 4 }, () => expect.objectContaining({ value: 0 })) })
    expect(fact.scenes[1]).toMatchObject({ ratings: expect.arrayContaining([{ optionId: secondChannel.channelKey,
      value: null, sourceMissingReason: 'DECLINED', missingReason: expect.any(String), feedback: expect.any(String), actionId: expect.any(String) }]) })
    expect(scoreSituationalModel(projectReachableSituationDefinitionForScoring(slot.definition, accepted.trajectory), accepted.responses,
      { responsesValidated: true }).metrics).toEqual([])
    answers[0].responseValue = 'rating_2'
    expect(() => normalizeSituationalSubmission(slot.definition, answers)).toThrow('当前选择没有补充回答入口')
  })
})
