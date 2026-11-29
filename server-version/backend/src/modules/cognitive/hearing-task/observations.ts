import { CognitiveScoringInputError, type ScoringTrial } from '../cognitive.types'

interface Observation {
  itemId: string
  playback: 'completed' | 'interrupted' | 'unavailable'
  interrupted: boolean
  response: 'choice' | 'unsure' | 'inaudible' | 'none'
  answerIndex: 0 | 1 | null
}

export function readSoundPairs<Q extends { itemId: string }, T extends Observation>(
  seed: string | undefined,
  total: number,
  trials: ScoringTrial<T>[],
  build: (seed: string, total: number) => Q[],
  parse: (input: unknown) => T,
  onAudible: (item: Q, answer: 0 | 1 | null) => void,
) {
  if (!seed) throw new CognitiveScoringInputError('Missing frozen audio seed')
  if (trials.length !== total)
    throw new CognitiveScoringInputError('Expected ' + total + ' sound records, got ' + trials.length)
  const plan = build(seed, total)
  const counts = {
    scheduledTrials: total,
    answeredTrials: 0,
    unsureTrials: 0,
    inaudibleTrials: 0,
    interruptedTrials: 0,
    playbackFailures: 0,
  }
  for (const [i, row] of trials.entries()) {
    const record = parse(row.payload)
    if (row.trialIndex !== i || record.itemId !== plan[i].itemId)
      throw new CognitiveScoringInputError('Unexpected frozen sound item at ' + i)
    if (record.interrupted) counts.interruptedTrials++
    else if (record.playback !== 'completed') counts.playbackFailures++
    else if (record.response === 'inaudible') counts.inaudibleTrials++
    else {
      if (record.response === 'unsure') counts.unsureTrials++
      else counts.answeredTrials++
      onAudible(plan[i], record.answerIndex)
    }
  }
  return {
    counts,
    flags: {
      noUsableAnswers: counts.answeredTrials === 0,
      interruption: counts.interruptedTrials > 0,
      playbackProblem: counts.playbackFailures > 0,
      reportedInaudible: counts.inaudibleTrials > 0,
      uncertain: counts.unsureTrials > 0,
    },
  }
}
