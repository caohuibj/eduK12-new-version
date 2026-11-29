import { createHash } from 'node:crypto'
import { CognitiveScoringInputError } from '../../cognitive.types'
import { calibrationFacts, renderFacts, enumerationPlan, enumerationValuesEqual, ENUMERATION_QUANTITIES } from './protocol'
import { parseEnumerationConfig, parseEnumerationTrial, type FormalRecord } from './schema'
import type { EnumerationConfig } from './protocol'
import type { ScoringTrial } from '../../cognitive.types'

function exclusionReasons(t: FormalRecord, formalExposureMs: number): string[] {
  const facts = t.timingFacts
  return [
    ...(t.recordOrigin !== 'live' ? ['recovered_without_timing'] : []),
    ...(t.responseValue === null ? ['missing_response'] : []),
    ...([t.stimulusOnsetPerfMs, t.maskOnsetPerfMs, t.responseStartedAtPerfMs, t.confirmedAtPerfMs].includes(null) ? ['missing_phase_clock'] : []),
    ...(facts.incomplete || !facts.stimulusFrameCount || !facts.maskFrameCount || facts.stimulusMaxFrameGapMs === null || facts.maskMaxFrameGapMs === null ? ['incomplete_timing_evidence'] : []),
    // A single frame gap spanning the entire planned exposure leaves it unresolved at this time scale.
    ...((facts.stimulusMaxFrameGapMs ?? 0) >= formalExposureMs ? ['frame_gap_spans_exposure'] : []),
    ...(t.stimulusOnsetPerfMs !== null && t.maskOnsetPerfMs !== null && (t.maskOnsetPerfMs - t.stimulusOnsetPerfMs < formalExposureMs
      || t.maskOnsetPerfMs - t.stimulusOnsetPerfMs > formalExposureMs + (facts.stimulusMaxFrameGapMs ?? 0)) ? ['inconsistent_exposure_clock'] : []),
    ...(facts.overflow ? ['telemetry_overflow'] : []),
    ...(t.calibrationReference === null ? ['missing_calibration_reference'] : []),
    ...(t.renderedStimulusReference === null ? ['missing_stimulus_reference'] : []),
    ...(t.interruptions.length ? ['interruption'] : []),
    ...(t.prematureInputs ? ['premature_input'] : []),
    ...(t.timedOut ? ['timeout'] : []),
  ]
}

const digest = (facts: (string | number)[]) => createHash('sha256').update(JSON.stringify(facts)).digest('hex')
const mean = (sum: number, count: number) => count ? sum / count : null
export function scoreEnumeration(input: { config: EnumerationConfig; trials: ScoringTrial<unknown>[]; randomSeed?: string }) {
  const config = parseEnumerationConfig(input.config)
  if (typeof input.randomSeed !== 'string' || !input.randomSeed.length || input.randomSeed.length > 256) throw new CognitiveScoringInputError('点数判断缺少冻结序列种子')
  if (input.trials.length !== config.totalTrials) throw new CognitiveScoringInputError('正式作答需 ' + config.totalTrials + ' 轮，收到 ' + input.trials.length + ' 轮')
  const excludedTrialReasons: Record<string, string[]> = {}
  const counts = ENUMERATION_QUANTITIES.map(targetValue => ({ targetValue, observed: 0, included: 0, correct: 0, over: 0, under: 0, signed: 0, absolute: 0 }))
  const durations: number[] = []
  let previousEnd = 0
  let settings: Omit<FormalRecord['display'], 'stimulusSeed'> | undefined
  for (const [index, trial] of input.trials.entries()) {
    const t = parseEnumerationTrial(trial.payload)
    const expected = enumerationPlan(config, input.randomSeed, index)
    if (trial.trialIndex !== index || !enumerationValuesEqual(t.plan, expected)) throw new CognitiveScoringInputError('正式试次与冻结数量序列不一致')
    if (t.startedAtPerfMs < previousEnd) throw new CognitiveScoringInputError('正式试次时钟重叠')
    previousEnd = t.endedAtPerfMs
    const { stimulusSeed, ...calibration } = t.display
    const expectedSeed = JSON.stringify([input.randomSeed, config.stimulusRecipe.id, 'test', index, 'test-' + index])
    if (stimulusSeed !== expectedSeed) throw new CognitiveScoringInputError('点阵位置种子与冻结呈现不一致')
    if (settings && !enumerationValuesEqual(settings, calibration)) throw new CognitiveScoringInputError('同一作答中的屏幕校准参数发生改变')
    const calibrationRef = digest(calibrationFacts(calibration))
    if ((t.calibrationReference !== null && t.calibrationReference !== calibrationRef)
      || (t.renderedStimulusReference !== null && t.renderedStimulusReference !== digest(renderFacts(config, input.randomSeed, calibrationRef)))) {
      throw new CognitiveScoringInputError('校准或刺激引用与冻结显示事实不一致')
    }
    settings = calibration
    const row = counts[expected.targetValue - 5]
    row.observed++
    if (t.maskOnsetPerfMs !== null && t.stimulusOnsetPerfMs !== null) durations.push(t.maskOnsetPerfMs - t.stimulusOnsetPerfMs)
    const reasons = exclusionReasons(t, config.stimulusRecipe.formalExposureMs)
    if (reasons.length) { excludedTrialReasons[index] = reasons; continue }
    const error = t.responseValue! - expected.targetValue
    row.included++
    row.correct += Number(error === 0)
    row.over += Number(error > 0)
    row.under += Number(error < 0)
    row.signed += error
    row.absolute += Math.abs(error)
  }
  const total = (key: 'included' | 'correct' | 'over' | 'under' | 'signed' | 'absolute') => counts.reduce((sum, row) => sum + row[key], 0)
  const included = total('included'), correct = total('correct')
  const excluded = input.trials.length - included
  return {
    score: 0, showProductIndex: false,
    metrics: {
      overallAccuracy: mean(correct, included), meanAbsoluteError: mean(total('absolute'), included), signedMeanError: mean(total('signed'), included),
      correctTrialCount: correct, overReportedTrialCount: total('over'), underReportedTrialCount: total('under'),
      expectedTrialCount: config.totalTrials, includedTrialCount: included, excludedTrialCount: excluded,
      meanObservedExposureMs: mean(durations.reduce((a, b) => a + b, 0), durations.length),
      maxObservedExposureMs: durations.length ? Math.max(...durations) : null,
      ...Object.fromEntries(counts.flatMap(row => [['correctAt' + row.targetValue, row.correct], ['includedAt' + row.targetValue, row.included]])),
      byQuantity: counts.map(row => ({ targetValue: row.targetValue, expected: config.totalTrials / 5, observed: row.observed, included: row.included,
        correct: row.correct, overReported: row.over, underReported: row.under, accuracy: mean(row.correct, row.included),
        meanAbsoluteError: mean(row.absolute, row.included), signedMeanError: mean(row.signed, row.included) })),
      excludedTrialReasons,
    },
    qualityFlags: { noIncludedRecords: included === 0, technicalExclusions: excluded > 0 },
  }
}
