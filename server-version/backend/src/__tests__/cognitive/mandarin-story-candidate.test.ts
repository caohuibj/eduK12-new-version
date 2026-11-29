import { describe, expect, it } from 'vitest'
import {
  practiceStory,
  storyForms,
  type StoryForm,
} from '../../modules/cognitive/banks/mandarin-story/materials'
import { scoreStoryForm, type StoryRecord } from '../../modules/cognitive/banks/mandarin-story/scoring'

function allCorrect(form: StoryForm): StoryRecord[] {
  return storyForms[form].map((story) => ({
    storyId: story.id,
    delivery: 'complete',
    answers: story.questions.map((question) => ({ itemId: question.id, choice: question.correct })),
  }))
}

describe('普通话口头故事理解候选材料', () => {
  it('keeps practice and the two forms disjoint and balances question types and key positions', () => {
    const stories = [practiceStory, ...storyForms.A, ...storyForms.B]
    expect(new Set(stories.map((s) => s.id)).size).toBe(5)
    expect(new Set(stories.map((s) => s.narration)).size).toBe(5)
    expect(new Set(stories.flatMap((s) => s.questions.map((q) => q.id))).size).toBe(15)
    for (const story of stories) {
      expect(story.questions.map((q) => q.kind).sort()).toEqual(['cause', 'fact', 'goal'])
      for (const question of story.questions) {
        expect(new Set(question.options).size).toBe(3)
        expect(question.evidence.length).toBeGreaterThan(0)
      }
    }
    for (const form of Object.values(storyForms))
      expect(form.flatMap((s) => s.questions.map((q) => q.correct)).sort()).toEqual([
        'A',
        'A',
        'B',
        'B',
        'C',
        'C',
      ])
  })
  it('matches a hand-scored A form including a wrong answer and an explicit omission', () => {
    const records: StoryRecord[] = [
      {
        storyId: 'A1',
        delivery: 'complete',
        answers: [
          { itemId: 'A1-1', choice: 'A' },
          { itemId: 'A1-2', choice: null },
          { itemId: 'A1-3', choice: 'A' },
        ],
      },
      {
        storyId: 'A2',
        delivery: 'complete',
        answers: [
          { itemId: 'A2-1', choice: 'B' },
          { itemId: 'A2-2', choice: 'C' },
          { itemId: 'A2-3', choice: 'A' },
        ],
      },
    ]
    expect(scoreStoryForm('A', records)).toEqual({
      validStories: 2,
      excludedStories: 0,
      byKind: {
        fact: { presented: 2, answered: 2, correct: 2, omitted: 0 },
        goal: { presented: 2, answered: 1, correct: 1, omitted: 1 },
        cause: { presented: 2, answered: 2, correct: 1, omitted: 0 },
      },
    })
  })
  it('excludes a partially heard story as a unit and does not count missing audio as an omission', () => {
    const records = allCorrect('B')
    records[0].delivery = 'interrupted'
    records[0].answers = records[0].answers.slice(0, 1)
    const result = scoreStoryForm('B', records)
    expect(result.excludedStories).toBe(1)
    for (const group of Object.values(result.byKind))
      expect(group).toEqual({ presented: 1, answered: 1, correct: 1, omitted: 0 })
    records[1].delivery = 'interrupted'
    expect(scoreStoryForm('B', records).byKind.fact.presented).toBe(0)
  })
  it('rejects records from the practice story or another form and reordered, missing or invalid answers', () => {
    const rows = allCorrect('A')
    expect(() => scoreStoryForm('B', rows)).toThrow()
    expect(() => scoreStoryForm('A', [])).toThrow()
    expect(() => scoreStoryForm('A', [{ ...rows[0], storyId: practiceStory.id }, rows[1]])).toThrow()
    expect(() => scoreStoryForm('A', [{ ...rows[0], answers: rows[0].answers.slice(1) }, rows[1]])).toThrow()
    expect(() =>
      scoreStoryForm('A', [{ ...rows[0], answers: [...rows[0].answers].reverse() }, rows[1]]),
    ).toThrow()
    const bad = structuredClone(rows)
    Object.assign(bad[0].answers[1], { choice: 'D' })
    expect(() => scoreStoryForm('A', bad)).toThrow()
  })
})
