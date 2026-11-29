import { createTrialEnvelope } from '../../modules/cognitive/v2/trial-envelope'
import { FINAL_SUBMISSION_MAX_BYTES, assertSubmissionPayloadSize } from '../../services/instrumentFinalSubmit'
import { describe, expect, it } from 'vitest'
import { CognitiveScoringInputError } from '../../modules/cognitive/cognitive.types'
import {
  configFor,
  encodeFrames,
  frameTimesUs,
  planFor,
  type Trial,
} from '../../modules/cognitive/tasks/mot/protocol'
import { score } from '../../modules/cognitive/tasks/mot/scorer'
import { executionEntries } from '../../modules/cognitive/tasks/mot/package'
import { participantPresentations } from '../../modules/cognitive/tasks/mot/participant-presentation'
import { buildCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { buildQualityAssessment } from '../../modules/cognitive/v2/quality'
import { projectThreeLayerReport } from '../../modules/cognitive/v2/report'
import fx from '../../modules/cognitive/tasks/mot/fixtures/2.0.0-2.0.0.json'
const config = configFor('experience'),
  randomSeed = 'mot-gold'
const rows = () => structuredClone(fx.cases[0].input.trials) as Array<{ trialIndex: number; payload: Trial }>
const run = (trials = rows()) => score({ config, randomSeed, trials })
describe('MOT frozen scoring', () => {
  it('calculates each target-load condition from the selected identities rather than client totals', () => {
    expect(run()).toEqual(fx.cases[0].expected)
    expect(run().metrics).toMatchObject({ trackedCount: 21, targetCount: 30, load2Rate: 0.5, load5Rate: 0.8 })
  })
  it('removes real animation stalls, retaining all independent good trials', () => {
    const data = rows()
    data[0].payload.frameOffsetsMs.splice(8, 4)
    const r = run(data)
    expect(r.metrics).toMatchObject({ validTrials: 8, excludedTrials: 1, unseenTrials: 0 })
    expect(r.qualityFlags.technicalExclusions).toBe(true)
  })
  it('excludes excessive cue and mask dwell separately from tracking accuracy', () => {
    const data = rows()
    const cue = data[0].payload,
      mask = data[1].payload
    cue.motionOn! += 10000
    cue.hideOn! += 10000
    cue.probeOn! += 10000
    cue.end += 10000
    mask.probeOn! += 10000
    mask.end += 10000
    expect(run(data).metrics).toMatchObject({ validTrials: 7, excludedTrials: 2 })
    expect(run(data).qualityFlags.technicalExclusions).toBe(true)
  })
  it('preserves the 50.000/50.001 ms quality boundary exactly with compact microsecond deltas', () => {
    for (const gap of [50, 50.001]) {
      const data = rows(),
        trial = data[0].payload
      trial.frameOffsetsMs = [0, gap, ...Array.from({ length: 1987 }, (_, i) => 54 + i * 4)]
      const original = run(data)
      data[0].payload = encodeFrames(trial)
      expect(frameTimesUs(data[0].payload)).toEqual(frameTimesUs(trial))
      expect(run(data)).toEqual(original)
      expect(original.metrics.excludedTrials).toBe(gap > 50 ? 1 : 0)
    }
  })
  it('submits all 45 research rounds at the 4096-frame limit with identical scoring', () => {
    const c = configFor('research'),
      sample = rows()[0].payload
    const trials = Array.from({ length: c.totalTrials }, (_, index) => {
      const p = planFor(c, randomSeed, index),
        cueOn = 10000.153 + 11000 * index,
        motionOn = cueOn + c.cueMs
      const trial: Trial = {
        ...sample,
        index,
        load: p.load,
        selected: p.targetIds,
        cueOn,
        motionOn,
        hideOn: motionOn + c.motionMs,
        probeOn: motionOn + c.motionMs + c.maskMs,
        end: motionOn + c.motionMs + c.maskMs + 300,
        frameOffsetsMs: Array.from(
          { length: 4096 },
          (_, i) => Math.round(motionOn * 1000 + (i * 8000000) / 4096) / 1000 - motionOn,
        ),
      }
      const payload = encodeFrames(trial)
      expect(frameTimesUs(payload)).toEqual(frameTimesUs(trial))
      return { trialIndex: index, original: trial, payload }
    })
    const envelope = trials.map(({ payload, trialIndex }) =>
      createTrialEnvelope({
        phase: 'test',
        trialIndex,
        startedAtPerfMs: payload.cueOn,
        endedAtPerfMs: payload.end,
        payload,
      }),
    )
    expect(() =>
      assertSubmissionPayloadSize({ trials: envelope }, FINAL_SUBMISSION_MAX_BYTES.cognitive),
    ).not.toThrow()
    const reduced = score({ config: c, randomSeed, trials })
    expect(reduced).toEqual(
      score({
        config: c,
        randomSeed,
        trials: trials.map((t) => ({ trialIndex: t.trialIndex, payload: t.original })),
      }),
    )
    expect(reduced.metrics).toMatchObject({ trackedRate: 1, validTrials: 45, excludedTrials: 0 })
  })
  it('rejects a reordered load, duplicate identity, short unmarked block and absent physical calibration', () => {
    const mutations: Array<(v: ReturnType<typeof rows>) => unknown> = [
      (v) => v.pop(),
      (v) => v.reverse(),
      (v) => v[0].payload.selected.fill(1),
      (v) => {
        v[0].payload.calibration.viewingDistanceMm = 0
      },
      (v) => {
        v[0].payload.load = v[0].payload.load === 2 ? 5 : 2
      },
      (v) => {
        v[0].payload.probeOn = v[0].payload.hideOn
      },
    ]
    for (const mutate of mutations) {
      const v = rows()
      mutate(v)
      expect(() => run(v)).toThrow(CognitiveScoringInputError)
    }
  })
  it('projects the real R3 material and denominators, hides the headline with no valid trials', () => {
    const e = executionEntries[0],
      def = buildCognitiveV2TaskDefinition(e),
      r = run()
    const input = {
      testType: e.testType,
      engineVersion: e.engineVersion,
      scoringVersion: e.scoringVersion,
      configVersion: '2.0.0',
      config,
      profile: 'experience' as const,
      protocolSignature: 'test',
      definition: def.report,
      participantPresentation: participantPresentations[0],
      metrics: r.metrics,
      metricDefinitions: def.metrics,
      qualityDefinitions: def.quality,
      score: {
        metrics: r.metrics,
        quality: buildQualityAssessment({ flags: r.qualityFlags, definitions: def.quality }),
        audit: { trialCount: 9, scorerVersion: e.scoringVersion },
      },
    }
    const report = projectThreeLayerReport(input)
    expect(report.reading?.feedback.summary).toContain('21')
    expect(report.reading?.professional?.metrics.some((m) => m.key === 'load5Valid')).toBe(true)
    expect(
      projectThreeLayerReport({
        ...input,
        score: {
          ...input.score,
          quality: buildQualityAssessment({ flags: { noUsable: true }, definitions: def.quality }),
        },
      }).headline,
    ).toEqual([])
  })
})
