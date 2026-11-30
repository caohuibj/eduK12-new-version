import { z } from 'zod'
import { StudentDevelopmentProtocolError } from '../private-bank'
import { emotionDomains, freezeEmotionPlan, type EmotionBank, type EmotionPlan } from './materials'
import type { EmotionConfig } from './identity'
import { emotionRecord, emotionStateSchema } from './steps'

export const emotionTranscript = z.object({ kind: z.literal('STUDENT_DEVELOPMENT_EMOTION_V1'), state: emotionStateSchema }).strict()
export type EmotionTranscript = z.infer<typeof emotionTranscript>
type Record = z.infer<typeof emotionRecord>
const nil = () => ({ planned: 0, presented: 0, valid: 0, correct: 0 })
const fail = (): never => { throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION') }

export function scoreEmotion(bank: EmotionBank, plan: EmotionPlan, records: readonly Record[]) {
  if (records.length > plan.formal.length) return fail()
  const groups = Object.fromEntries(emotionDomains.map(domain => [domain, nil()])) as
    { [D in typeof emotionDomains[number]]: ReturnType<typeof nil> }
  const items = new Map(bank.map(row => [row.id, row]))
  for (const row of plan.formal) groups[row.domain].planned++
  for (const [index, row] of records.entries()) {
    const entry = plan.formal[index]
    const item = items.get(entry.id)
    if (!item || row.id !== entry.id || Boolean(row.choice) === Boolean(row.removal)
      || (row.choice && (!item.options.some(option => option.id === row.choice) || row.elapsedMs >= plan.itemMs))) return fail()
    const counts = groups[entry.domain]
    counts.presented++
    if (!row.choice) continue
    counts.valid++
    counts.correct += Number(row.choice === item.key)
  }
  const summary = Object.values(groups).reduce((sum, row) => ({
    planned: sum.planned + row.planned, presented: sum.presented + row.presented, valid: sum.valid + row.valid, correct: sum.correct + row.correct,
  }), nil())
  const withRate = (c: ReturnType<typeof nil>, min: number) => ({ ...c, accuracy: c.valid >= min ? c.correct / c.valid : null })
  return { total: withRate(summary, 10), domains: Object.fromEntries(Object.entries(groups).map(([domain, c]) => [domain, withRate(c, 3)])),
    ambiguityN: records.filter(row => row.removal === 'AMBIGUITY_REVIEW').length }
}

export function scoreEmotionTranscript(bank: EmotionBank, config: EmotionConfig, seed: string, transcript: EmotionTranscript) {
  const plan = freezeEmotionPlan(bank, config, seed)
  if (plan.planHash !== transcript.state.planHash || transcript.state.phase !== 'finished'
    || !transcript.state.endReason || (transcript.state.records.length > 0 && transcript.state.practiceCorrect !== 2)) return fail()
  return scoreEmotion(bank, plan, transcript.state.records)
}
