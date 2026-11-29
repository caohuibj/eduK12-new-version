import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { scoreStoryForm } from '../../banks/mandarin-story/scoring'
import { storyForms } from '../../banks/mandarin-story/materials'
import { configSchema, trialSchema, type Config, type RecordRow } from './schema'
import { formFor } from './protocol'
export function score({
  config,
  trials,
  randomSeed,
}: {
  config: Config
  trials: ScoringTrial<RecordRow>[]
  randomSeed?: string
}) {
  if (!configSchema.safeParse(config).success || !randomSeed || trials.length !== config.totalTrials)
    throw new CognitiveScoringInputError('故事配置、数量或分配种子不符')
  const form = formFor(randomSeed)
  const records = trials.map((trial, i) => {
    const row = trialSchema.parse(trial.payload)
    const story = storyForms[form][i]
    const clips = [story.id, ...story.questions.map((q) => q.id)]
    if (
      trial.trialIndex !== i ||
      row.storyId !== story.id ||
      row.finishedClips.some((id, j) => id !== clips[j]) ||
      row.answers.length > Math.max(0, row.finishedClips.length - 1) ||
      (row.delivery === 'complete' && row.finishedClips.length !== clips.length)
    )
      throw new CognitiveScoringInputError('作答须对应本次分配及完整播放的题目')
    return row
  })
  const result = scoreStoryForm(form, records)
  const metrics: Record<string, number> = {
    validStories: result.validStories,
    excludedStories: result.excludedStories,
  }
  for (const key of ['fact', 'goal', 'cause'] as const) {
    const group = result.byKind[key]
    metrics[key + 'Presented'] = group.presented
    metrics[key + 'Correct'] = group.correct
    metrics[key + 'Omitted'] = group.omitted
    metrics[key + 'Answered'] = group.answered
  }
  return {
    score: 0,
    showProductIndex: false,
    metrics,
    qualityFlags: { noValid: result.validStories === 0, excluded: result.excludedStories > 0 },
  }
}
