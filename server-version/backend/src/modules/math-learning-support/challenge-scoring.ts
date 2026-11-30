import { z } from 'zod'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import type { MathChallengeMaterial } from './learning-materials'

const option = z.enum(['A', 'B', 'C', 'D'])
export const mathChallengeResponseSchema = z.object({
  itemId: z.string().min(1), outcome: z.enum(['ANSWERED', 'SKIPPED', 'TIMEOUT', 'INTERRUPTED']),
  optionKey: option.nullable(), elapsedMs: z.number().int().min(0).max(60_000),
}).strict().refine(answer => (answer.outcome === 'ANSWERED') === (answer.optionKey !== null))
export const mathChallengeRoundSchema = z.object({
  round: z.number().int().min(1).max(12),
  choice: z.enum(['lower', 'higher']).nullable(),
  selectionOutcome: z.enum(['CHOSEN', 'SKIPPED', 'INTERRUPTED']),
  answer: mathChallengeResponseSchema.nullable(),
}).strict().refine(row => (row.choice !== null) === (row.selectionOutcome === 'CHOSEN') && (row.choice !== null || row.answer === null))
type Answer = z.infer<typeof mathChallengeResponseSchema>
type Round = z.infer<typeof mathChallengeRoundSchema>

export function calibrateMathChallenge(material: MathChallengeMaterial, answers: readonly Answer[]) {
  const wrongReference = answers.length > material.calibration.length || answers.some((answer, i) =>
    answer.itemId !== material.calibration[i]?.item_id || answer.elapsedMs > material.maximum_item_ms)
  if (wrongReference) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  const tiers = ([1, 2, 3] as const).map(tier => {
    const rows = material.calibration.flatMap((item, i) => item.tier === tier && answers[i]?.outcome === 'ANSWERED'
      ? [answers[i].optionKey === item.answer_key] : [])
    return { tier, valid: rows.length, correct: rows.filter(Boolean).length }
  })
  if (tiers.some(tier => tier.valid !== 4)) return { status: 'CALIBRATION_INCOMPLETE' as const, tiers, contrast: null }
  const lower = ([1, 2] as const).find(tier => tiers[tier - 1].correct >= 3
    && (tiers[tier].correct === 1 || tiers[tier].correct === 2))
  if (!lower) return { status: 'NO_CALIBRATED_CONTRAST' as const, tiers, contrast: null }
  return { status: 'CALIBRATED' as const, tiers, contrast: { lower, higher: lower === 1 ? 2 as const : 3 as const } }
}

export function scoreMathChallenge(material: MathChallengeMaterial, answers: readonly Answer[], rounds: readonly Round[]) {
  const calibration = calibrateMathChallenge(material, answers)
  if (rounds.length > material.rounds.length || rounds.length > 0 && !calibration.contrast)
    throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  const byReward = { 1: { valid: 0, higher: 0 }, 2: { valid: 0, higher: 0 }, 3: { valid: 0, higher: 0 } }
  const execution = { lower: { valid: 0, correct: 0 }, higher: { valid: 0, correct: 0 } }
  let earnedPoints = 0
  rounds.forEach((row, i) => {
    const plan = material.rounds[i]
    if (row.round !== plan.round || row.answer && (!row.choice || !calibration.contrast))
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    if (!row.choice) return
    const reward = byReward[plan.higher_reward]
    reward.valid++
    reward.higher += Number(row.choice === 'higher')
    if (!row.answer) return
    const item = material.execution_pool[calibration.contrast![row.choice]][plan.execution_item_index]
    if (!item || item.item_id !== row.answer.itemId || row.answer.elapsedMs > material.maximum_item_ms)
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    if (row.answer.outcome !== 'ANSWERED') return
    const correct = row.answer.optionKey === item.answer_key
    execution[row.choice].valid++
    execution[row.choice].correct += Number(correct)
    if (correct) earnedPoints += row.choice === 'higher' ? plan.higher_reward : plan.lower_reward
  })
  const totals = Object.values(byReward)
  const validChoices = totals.reduce((sum, row) => sum + row.valid, 0)
  const higherChoices = totals.reduce((sum, row) => sum + row.higher, 0)
  return { calibration, validChoices, higherChoices,
    challengeChoiceRate: validChoices >= material.minimum_valid_choices ? higherChoices / validChoices : null,
    earnedPoints,
    byReward: Object.entries(byReward).map(([points, row]) => ({ points: Number(points), ...row,
      rate: row.valid === 4 ? row.higher / row.valid : null })),
    lowerExecution: { ...execution.lower, rate: execution.lower.valid ? execution.lower.correct / execution.lower.valid : null },
    higherExecution: { ...execution.higher, rate: execution.higher.valid ? execution.higher.correct / execution.higher.valid : null },
  }
}
