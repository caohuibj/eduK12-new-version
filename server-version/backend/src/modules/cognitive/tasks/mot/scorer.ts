import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { configSchema, trialSchema } from './schema'
import { timingFault, frameTimesUs, fieldSize, loads, planFor, type Config, type Trial } from './protocol'
export function score(input: { config: Config; randomSeed?: string; trials: ScoringTrial<Trial>[] }) {
  const c = configSchema.safeParse(input.config)
  if (!c.success || !input.randomSeed || !input.trials.length || input.trials.length > c.data.totalTrials)
    throw new CognitiveScoringInputError('追踪需要与冻结配置一致的正式记录')
  const config = c.data,
    counts = Object.fromEntries(loads.map((k) => [k, { valid: 0, hits: 0, targets: 0 }]))
  let interrupted = false,
    excluded = 0,
    valid = 0,
    hits = 0,
    targets = 0,
    complete = 0
  let calibration: Trial['calibration'] | undefined
  for (const [index, row] of input.trials.entries()) {
    const checked = trialSchema.safeParse(row.payload),
      plan = planFor(config, input.randomSeed, index)
    if (!checked.success) throw new CognitiveScoringInputError('追踪画面或选择记录无效')
    const t = checked.data
    if (
      row.trialIndex !== index ||
      t.index !== index ||
      t.load !== plan.load ||
      new Set(t.selected).size !== t.selected.length ||
      t.selected.length > plan.load
    )
      throw new CognitiveScoringInputError('追踪顺序、目标负荷或所选球不匹配')
    if (
      calibration &&
      Object.keys(calibration).some(
        (k) => calibration![k as keyof typeof calibration] !== t.calibration[k as keyof typeof calibration],
      )
    )
      throw new CognitiveScoringInputError('同一场次不能更换校准')
    calibration = t.calibration
    if (fieldSize(calibration) > Math.min(calibration.viewportWidth, calibration.viewportHeight))
      throw new CognitiveScoringInputError('追踪图框无法按冻结大小呈现')
    const times = [t.cueOn, t.motionOn, t.hideOn, t.probeOn, t.end].filter((x): x is number => x !== null)
    const timesUs = frameTimesUs(t)
    const frames = timesUs.map((us) => us / 1000)
    if (
      times.some((v, i) => i > 0 && v < times[i - 1]) ||
      (t.motionOn === null && (frames.length > 0 || t.hideOn !== null)) ||
      (t.hideOn === null && t.probeOn !== null) ||
      (t.probeOn === null && t.selected.length > 0) ||
      frames.some((v, i) => (i === 0 ? v !== 0 : v <= frames[i - 1])) ||
      (t.motionOn !== null && frames.some((v) => v > (t.hideOn ?? t.end) - t.motionOn! + 0.01))
    )
      throw new CognitiveScoringInputError('追踪阶段或动画时钟无效')
    if (t.stop !== 'complete') {
      if (index + 1 !== input.trials.length)
        throw new CognitiveScoringInputError('中断后不能继续记录正式轮次')
      interrupted = true
      excluded++
      continue
    }
    if (
      t.selected.length !== plan.load ||
      t.motionOn === null ||
      t.hideOn === null ||
      t.probeOn === null ||
      !frames.length ||
      Math.round(t.motionOn * 1000) - Math.round(t.cueOn * 1000) < config.cueMs * 1000 ||
      Math.round(t.hideOn * 1000) - Math.round(t.motionOn * 1000) < config.motionMs * 1000 ||
      Math.round(t.probeOn * 1000) - Math.round(t.hideOn * 1000) < config.maskMs * 1000
    )
      throw new CognitiveScoringInputError('追踪需要完整提示、运动、遮盖和指定数量的选择')
    complete++
    if (timingFault(t, config, timesUs)) {
      excluded++
      continue
    }
    const found = t.selected.filter((id) => plan.targetIds.includes(id)).length
    counts[t.load].valid++
    counts[t.load].hits += found
    counts[t.load].targets += t.load
    valid++
    targets += t.load
    hits += found
  }
  if (!interrupted && input.trials.length !== config.totalTrials)
    throw new CognitiveScoringInputError('追踪正式记录不完整')
  const byLoad = Object.fromEntries(
    loads.flatMap((k) => [
      ['load' + k + 'Rate', counts[k].targets ? counts[k].hits / counts[k].targets : null],
      ['load' + k + 'Hits', counts[k].hits],
      ['load' + k + 'Valid', counts[k].valid],
    ]),
  )
  return {
    score: 0,
    showProductIndex: false,
    metrics: {
      trackedRate: valid ? hits / targets : null,
      trackedCount: hits,
      targetCount: targets,
      validTrials: valid,
      excludedTrials: excluded,
      unseenTrials: config.totalTrials - input.trials.length,
      ...byLoad,
    },
    qualityFlags: {
      noUsable: valid === 0,
      interrupted,
      technicalExclusions: excluded > (interrupted ? 1 : 0),
      incompleteLoads: loads.some((k) => counts[k].valid === 0),
    },
  }
}
