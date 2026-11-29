import type { ScoringTrial, CognitiveScoreResult } from '../../cognitive.types'
import { readSoundPairs } from '../../hearing-task/observations'
import { delayPlan } from './protocol'
import { trialSchema, type SoundConfig, type SoundRecord } from './schema'

export function score(input: {
  randomSeed?: string
  config: SoundConfig
  trials: ScoringTrial<SoundRecord>[]
}): CognitiveScoreResult {
  const total = input.config.totalTrials
  const empty = () => ({ same: 0, different: 0, hits: 0, falseAlarms: 0 })
  const cells = { immediate: empty(), shortDelay: empty(), longDelay: empty() }
  const { counts, flags } = readSoundPairs(
    input.randomSeed,
    total,
    input.trials,
    delayPlan,
    (t) => trialSchema.parse(t),
    (q, answer) => {
      if (answer === null) return
      const cell = cells[q.condition]
      if (q.firstHz === q.secondHz) {
        cell.same++
        if (answer === 1) cell.falseAlarms++
      } else {
        cell.different++
        if (answer === 1) cell.hits++
      }
    },
  )
  const min = Math.max(3, Math.ceil(total / 12))
  const base = cells.immediate
  const n = base.same + base.different
  const baselineAccuracy = n ? (base.same - base.falseAlarms + base.hits) / n : null
  const baselineUsable =
    base.same >= min && base.different >= min && baselineAccuracy !== null && baselineAccuracy >= 0.75
  const metrics: Record<string, number | null> = { ...counts, baselineAccuracy }
  const qualityFlags: Record<string, boolean> = { ...flags, baselineLimited: !baselineUsable }
  for (const [key, c] of Object.entries(cells)) {
    const usable = key === 'immediate' || baselineUsable
    metrics[key + 'Same'] = c.same
    metrics[key + 'Different'] = c.different
    metrics[key + 'Hits'] = c.hits
    metrics[key + 'FalseAlarms'] = c.falseAlarms
    metrics[key + 'HitRate'] = usable && c.different >= min ? c.hits / c.different : null
    metrics[key + 'FalseAlarmRate'] = usable && c.same >= min ? c.falseAlarms / c.same : null
    qualityFlags[key + 'Sparse'] = c.same < min || c.different < min
  }
  return { score: 0, showProductIndex: false, metrics, qualityFlags }
}
