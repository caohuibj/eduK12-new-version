import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { reviewGrad, gradStatistics } from './analysis'
import { formalPlan, expand, type Block, type Config } from './protocol'
import { configSchema, trialSchema } from './schema'
export function score(input: { config: Config; randomSeed?: string; trials: ScoringTrial<Block>[] }) {
  if (input.trials.length !== 1 || input.trials[0].trialIndex !== 0)
    throw new CognitiveScoringInputError('渐变持续操作需要一段连续的呈现记录')
  try {
    const c = configSchema.parse(input.config),
      b = trialSchema.parse(input.trials[0].payload),
      plan = formalPlan(c, input.randomSeed ?? '')
    if (
      b.stages.length > plan.length ||
      b.stages[0].startUs !== 0 ||
      b.endUs < b.startUs ||
      b.stages.some((s) => s.framesUs[0] !== 0 || s.framesUs.some((v, i) => i > 0 && v <= s.framesUs[i - 1]))
    )
      throw Error('画面时序无效')
    const raw = expand(b, plan),
      review = reviewGrad(raw, plan),
      s = gradStatistics(review)
    let maxGap = 0
    for (let i = 1; i < raw.frames.length; i++)
      maxGap = Math.max(maxGap, raw.frames[i].atMs - raw.frames[i - 1].atMs)
    maxGap = Math.max(maxGap, raw.endedAtPerfMs - raw.frames[raw.frames.length - 1].atMs)
    const interrupted = b.status !== 'complete',
      paintStall = maxGap >= c.transitionMs / 2 || b.stopReason === 'paint_stall',
      noResponse = s.hits + s.falseAlarms === 0
    const usable = !interrupted && !paintStall && !noResponse
    return {
      score: 0,
      showProductIndex: false,
      metrics: {
        omissionRate: usable && s.city ? s.omissions / s.city : null,
        falseAlarmRate: usable && s.mountain ? s.falseAlarms / s.mountain : null,
        goCount: s.city,
        noGoCount: s.mountain,
        hitCount: s.hits,
        omissionCount: s.omissions,
        falseAlarmCount: s.falseAlarms,
        medianRtMs: usable ? s.medianMs : null,
        rtSdMs: usable ? s.sdMs : null,
        rtCv: usable ? s.cv : null,
        rtCount: s.rtCount,
        missingCount: c.imageCount - s.city - s.mountain,
        maxFrameGapMs: maxGap,
      },
      qualityFlags: { interrupted, paintStall, noResponse, insufficientRt: s.rtCount < 2 },
    }
  } catch (e) {
    throw new CognitiveScoringInputError('渐变时序或反应记录无效：' + (e instanceof Error ? e.message : ''))
  }
}
