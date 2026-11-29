import { storyForms, type Choice, type QuestionKind, type StoryForm } from './materials'

export interface StoryRecord {
  storyId: string
  delivery: 'complete' | 'interrupted'
  answers: ReadonlyArray<{ itemId: string; choice: Choice | null }>
}

interface Counts {
  presented: number
  answered: number
  correct: number
  omitted: number
}

function counts(): Counts {
  return { presented: 0, answered: 0, correct: 0, omitted: 0 }
}

// Each record belongs to a specific recording script and its fixed oral question order.
// An explicit omission is observable. A missing response record is ambiguous.
export function scoreStoryForm(form: StoryForm, records: readonly StoryRecord[]) {
  const stories = storyForms[form]
  if (!stories || records.length !== stories.length) throw new Error('故事版本或记录数不符')
  const byKind: Record<QuestionKind, Counts> = { fact: counts(), goal: counts(), cause: counts() }
  let excludedStories = 0
  for (const [index, story] of stories.entries()) {
    const record = records[index]
    if (record.storyId !== story.id || !['complete', 'interrupted'].includes(record.delivery))
      throw new Error('记录与施测故事或播放状态不符')
    const complete = record.delivery === 'complete'
    if (
      record.answers.length > story.questions.length ||
      (complete && record.answers.length !== story.questions.length)
    )
      throw new Error('作答记录不完整或重复')
    if (!complete) excludedStories++
    for (const [itemIndex, answer] of record.answers.entries()) {
      const question = story.questions[itemIndex]
      if (question.id !== answer.itemId || (answer.choice !== null && !['A', 'B', 'C'].includes(answer.choice)))
        throw new Error('题目、顺序或作答选项无效')
      if (complete) {
        const result = byKind[question.kind]
        result.presented++
        if (answer.choice === null) result.omitted++
        else {
          result.answered++
          if (answer.choice === question.correct) result.correct++
        }
      }
    }
  }
  return { validStories: stories.length - excludedStories, excludedStories, byKind }
}
