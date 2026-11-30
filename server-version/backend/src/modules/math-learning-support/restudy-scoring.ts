import { z } from 'zod'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import type { MathRestudyMaterial } from './learning-materials'

const index = z.number().int().min(0).max(11)
const count = z.number().int().nonnegative()
const status = z.enum(['ANSWERED', 'SKIPPED', 'TIMEOUT', 'INTERRUPTED', 'SEGMENT_TIME_LIMIT', 'NOT_REACHED'])
const option = z.enum(['A', 'B', 'C', 'D'])
export const mathRestudyResponseSchema = z.object({
  itemId: z.string().min(1), optionKey: option.nullable(), status, elapsedMs: count,
}).strict().refine(row => (row.optionKey !== null) === (row.status === 'ANSWERED'))
const exposure = z.object({
  cardIndex: index, serverElapsedMs: count, clientVisibleMs: count, foreground: z.boolean(), interrupted: z.boolean(),
}).strict()
export const mathRestudyRoundSchema = z.object({
  round: z.union([z.literal(1), z.literal(2)]), startedAt: count, endedAt: count.nullable(), completed: z.boolean(),
  learningExposureValid: z.boolean(), restudyExposureValid: z.boolean(),
  initial: z.array(exposure).max(12), restudy: z.array(exposure).max(4),
  pre: z.array(mathRestudyResponseSchema).max(12), post: z.array(mathRestudyResponseSchema).max(12),
  selected: z.array(index).max(4),
  feedbackViews: z.array(z.object({ itemId: z.string().min(1), viewedAt: count }).strict()).max(12),
}).strict()
export type MathRestudyRound = z.infer<typeof mathRestudyRoundSchema>
export type MathRestudyResponse = z.infer<typeof mathRestudyResponseSchema>

function checkedAnswers(items: MathRestudyMaterial['rounds'][number]['pretest'], rows: MathRestudyResponse[], limitMs: number) {
  const answers = new Map<string, number>()
  rows.forEach((row, index) => {
    const item = items[index]
    if (!item || item.item_id !== row.itemId || row.elapsedMs > limitMs)
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    if (row.status === 'ANSWERED') answers.set(item.rule_id, Number(row.optionKey === item.answer_key))
  })
  return answers
}

function hasCompleteExposure(rows: MathRestudyRound['initial'], cardIndices: number[], duration: number) {
  return rows.length === cardIndices.length && rows.every((row, index) => row.cardIndex === cardIndices[index]
    && row.serverElapsedMs >= duration && row.serverElapsedMs < 2 * duration && row.clientVisibleMs === duration
    && row.foreground && !row.interrupted)
}

export function scoreMathRestudy(material: MathRestudyMaterial, records: MathRestudyRound[], timeZone: string) {
  const visits = material.rounds.map((round, index) => {
    const record = records[index]
    if (record && (record.round !== round.round || (record.completed && (record.endedAt === null || record.endedAt < record.startedAt
      || record.pre.length !== 12 || record.post.length !== 12 || record.selected.length !== 4))
      || new Set(record.selected).size !== record.selected.length
      || (round.condition === 'assigned' && record.selected.length > 0
        && round.assigned_indices_zero_based.some((card, i) => card !== record.selected[i]))))
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    const pre = checkedAnswers(round.pretest, record?.pre ?? [], material.maximum_item_ms)
    const post = checkedAnswers(round.posttest, record?.post ?? [], material.maximum_item_ms)
    const pairs = [...pre].filter(([id]) => post.has(id))
    const preCorrect = [...pre.values()].reduce((total, answer) => total + answer, 0)
    const postCorrect = [...post.values()].reduce((total, answer) => total + answer, 0)
    const minimum = material.minimum_paired_items_per_round
    const enough = record?.completed && record.learningExposureValid && record.restudyExposureValid && pairs.length >= minimum
      && hasCompleteExposure(record.initial, round.learning_cards.map((_, index) => index), material.initial_learning_ms_per_card)
      && hasCompleteExposure(record.restudy, record.selected, round.restudy_ms_per_card)
    const selected = (record?.selected ?? []).map(card => round.learning_cards[card].rule_id)
    const weakN = pre.size - preCorrect
    const selectedWeakN = selected.filter(id => pre.get(id) === 0).length
    const selectedMissingN = selected.filter(id => !pre.has(id)).length
    return {
      condition: round.condition, completed: Boolean(record?.completed),
      preValid: pre.size, preCorrect, preAccuracy: pre.size >= minimum ? preCorrect / pre.size : null,
      postValid: post.size, postCorrect, postAccuracy: post.size >= minimum ? postCorrect / post.size : null,
      pairedN: pairs.length,
      pairedGainPp: enough ? 100 * pairs.reduce((delta, [id, before]) => delta + post.get(id)! - before, 0) / pairs.length : null,
      selectedN: selected.length, weakN, selectedWeakN, selectedMissingN,
      weakSelectionCoverage: round.condition === 'self' && selected.length === round.self_select_count && weakN
        ? selectedWeakN / Math.min(round.self_select_count, weakN) : null,
      feedbackViews: record?.feedbackViews.length ?? 0,
    }
  })
  const [first, second] = records
  const date = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const crossDay = Boolean(first && second && date.format(first.startedAt) !== date.format(second.startedAt))
  const self = visits.find(row => row.condition === 'self')!
  const assigned = visits.find(row => row.condition === 'assigned')!
  return { self, assigned, crossDay, gainDifferencePp: !crossDay && self.pairedGainPp !== null && assigned.pairedGainPp !== null
    ? self.pairedGainPp - assigned.pairedGainPp : null }
}
