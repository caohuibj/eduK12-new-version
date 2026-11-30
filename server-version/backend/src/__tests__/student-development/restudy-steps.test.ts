import { describe, expect, it } from 'vitest'
import { bank, scope } from './fixtures/learning-synthetic'
import { freezeRestudyPlan, m04FeedbackPolicyHash } from '../../modules/student-development/learning/protocol'
import { commitRestudyStep, initializeRestudySteps, presentRestudyStep } from '../../modules/student-development/learning/restudy-steps'
import { scoreRestudyAllocation } from '../../modules/student-development/learning/scoring'

describe('limited M04 pretest feedback', () => {
  it('discloses only one requested answer after 12 locks in each condition and closes the window before restudy', () => {
    const plan = freezeRestudyPlan(bank, { ...scope, task: 'M04' })
    expect(plan.feedbackPolicyHash).toBe(m04FeedbackPolicyHash)
    let now = 0
    let state = initializeRestudySteps(plan, now)
    const present = () => {
      const result = presentRestudyStep(bank, plan, state, state.revision, now)
      state = result.state
      return result.view
    }
    const commit = (command: unknown, elapsed = 0) => {
      now += elapsed
      const result = commitRestudyStep(bank, plan, state, state.revision, command, now)
      state = result.state
      return result.view
    }

    function learn(count: number) {
      for (let i = 0; i < count; i++) {
        expect(present()).toMatchObject({ phase: 'study', stimulus: { durationMs: 4000 } })
        commit({ kind: 'next' }, 4000)
      }
    }

    function pretest(ids: string[], wrongFrom: number) {
      const forbidden = { kind: 'reveal', itemId: ids[0] }
      for (const [i, id] of ids.entries()) {
        const view = present()
        expect(view).toMatchObject({ phase: 'restudyPretest', stimulus: { id } })
        expect(view).not.toHaveProperty('stimulus.key')
        expect(view).not.toHaveProperty('stimulus.word')
        expect(() => commit(forbidden)).toThrow('PROTOCOL_DEVIATION')
        commit({ kind: 'pretest', option: i < wrongFrom ? 'A' : 'B', level: 75 })
      }
    }

    function posttest(ids: string[]) {
      for (const id of ids) {
        const view = present()
        expect(view).toMatchObject({ phase: 'restudyPosttest', stimulus: { id } })
        expect(view).not.toHaveProperty('stimulus.key')
        expect(() => commit({ kind: 'reveal', itemId: id })).toThrow('PROTOCOL_DEVIATION')
        commit({ kind: 'posttest', option: 'A' })
      }
    }

    learn(4)
    pretest(plan.practice, 2)
    expect(present()).toMatchObject({ phase: 'restudyFeedback', studyCount: 2 })
    commit({ kind: 'restudy', items: plan.practice.slice(0, 2) })
    learn(2)
    posttest(plan.practice)
    expect(present()).toMatchObject({ phase: 'practiceReview', completedPracticeItems: 4 })
    commit({ kind: 'next' })

    for (const round of plan.groups) {
      learn(12)
      pretest(round.items, 6)
      const reveal = { kind: 'reveal', itemId: round.items[0] }
      expect(() => commit(reveal)).toThrow('PROTOCOL_DEVIATION')
      const feedback = present()
      expect(feedback).toMatchObject({ phase: 'restudyFeedback', condition: round.condition, studyCount: 6 })
      expect(JSON.stringify(feedback)).not.toMatch(/correctText|selectedText|studyTarget|合成词/)
      const foreignId = plan.groups.find(other => other.groupId !== round.groupId)!.items[0]
      expect(() => commit({ kind: 'reveal', itemId: foreignId })).toThrow('PROTOCOL_DEVIATION')
      const known = bank.M04.find(row => row.id === round.items[0])!
      const prior = state
      expect(commit(reveal)).toEqual({ phase: 'restudyAnswerDetail', itemId: known.id, cue: known.stimulus.cue,
        selectedText: known.stimulus.studyTarget, correctText: known.stimulus.studyTarget })
      expect(() => commitRestudyStep(bank, plan, state, prior.revision, reveal, now)).toThrow('PROTOCOL_DEVIATION')
      expect(() => commit({ kind: 'pretest', option: 'B', level: 100 })).toThrow('PROTOCOL_DEVIATION')
      const chosen = round.items.slice(0, 6)
      expect(() => commit({ kind: 'restudy', items: [...chosen.slice(0, 5), chosen[0]] })).toThrow('PROTOCOL_DEVIATION')
      expect(() => commit(round.condition === 'selected' ? { kind: 'restudy' } : { kind: 'restudy', items: chosen }))
        .toThrow('PROTOCOL_DEVIATION')
      commit(round.condition === 'selected' ? { kind: 'restudy', items: chosen } : { kind: 'restudy' })
      expect(() => commit(reveal)).toThrow('PROTOCOL_DEVIATION')
      learn(6)
      posttest(round.items)
      expect(state.rounds.find(value => value.groupId === round.groupId)).toMatchObject({
        restudied: round.assignedRestudy ?? chosen,
        feedbackOpened: [known.id],
      })
    }
    expect(() => commit({ kind: 'reveal', itemId: plan.groups[1].items[0] })).toThrow('PROTOCOL_DEVIATION')
    expect(state.endReason).toBe('COMPLETED')
    expect(scoreRestudyAllocation(bank, plan, state.rounds)).toMatchObject({
      gainDifferencePP: 0,
      groups: [{ preAccuracy: 0.5, postAccuracy: 1, gainPP: 50 }, { preAccuracy: 0.5, postAccuracy: 1, gainPP: 50 }],
    })
  })
})
