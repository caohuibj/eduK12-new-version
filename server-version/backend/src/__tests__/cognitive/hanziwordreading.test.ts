import { describe, expect, it } from 'vitest'
import { CognitiveScoringInputError } from '../../modules/cognitive/cognitive.types'
import { cards, practices } from '../../modules/cognitive/tasks/hanziwordreading/bank'
import {
  bandKeys,
  forms,
  formalOrder,
  makeConfig,
  configVersionFor,
  type RawOralTrial,
} from '../../modules/cognitive/tasks/hanziwordreading/protocol'
import { scoreOral } from '../../modules/cognitive/tasks/hanziwordreading/scorer'
import { reviewedOralIdentity } from '../../modules/cognitive/tasks/hanziwordreading/administration'
import { executionEntries } from '../../modules/cognitive/tasks/hanziwordreading/package'
import { participantPresentations } from '../../modules/cognitive/tasks/hanziwordreading/participant-presentation'
import { buildCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { projectThreeLayerReport } from '../../modules/cognitive/v2/report'
import { buildQualityAssessment } from '../../modules/cognitive/v2/quality'
import golden from '../../modules/cognitive/tasks/hanziwordreading/fixtures/1.0.0-1.0.0.json'
const config = makeConfig('g1-2', 'A', 'experience'),
  randomSeed = 'oral-fixed-hand-graded'
const fixture = () =>
  structuredClone(golden.cases[0].input.trials) as Array<{ trialIndex: number; payload: RawOralTrial }>
const score = (trials = fixture()) => scoreOral({ config, randomSeed, trials })
describe('分年级口头认读', () => {
  it('keeps two non-overlapping project forms and separate practice, balances single and double words for every grade and profile', () => {
    const rows = bandKeys.flatMap((b) => [...practices[b], ...forms.flatMap((f) => cards[b][f])])
    expect(new Set(rows.map((r) => r.id)).size).toBe(78)
    expect(new Set(rows.map((r) => r.text)).size).toBe(78)
    for (const b of bandKeys)
      for (const f of forms)
        for (const profile of ['experience', 'standard', 'research'] as const) {
          const c = makeConfig(b, f, profile),
            items = formalOrder(c, 'frozen-seed')
          expect(items).toHaveLength(c.totalTrials)
          expect(items.filter((i) => i.kind === 'word')).toHaveLength(c.totalTrials / 2)
          expect(
            items.every((i) => i.readings.length > 0 && Array.from(i.text).length === (i.kind === 'word' ? 2 : 1)),
          ).toBe(true)
          expect(
            reviewedOralIdentity({
              testType: 'hanziwordreading',
              engineVersion: '1.0.0',
              scoringVersion: '1.0.0',
              configVersion: configVersionFor(b, f),
              config: c,
            }),
          ).toBe(true)
        }
    expect(
      reviewedOralIdentity({
        testType: 'hanziwordreading',
        engineVersion: '1.0.0',
        scoringVersion: '1.0.0',
        configVersion: '1.0.0-g5-6-b',
        config,
      }),
    ).toBe(false)
  })
  it('reproduces independently calculated goldens, with spontaneous correction accepted and uncertain pronunciation excluded', () => {
    expect(score()).toEqual(golden.cases[0].expected)
    expect(score().metrics).toMatchObject({
      acceptedCount: 3,
      countableCount: 5,
      acceptedRate: 0.6,
      noResponseCount: 1,
    })
  })
  it('preserves a clear non-response and excludes an indeterminate accent without assigning it as an error', () => {
    for (const outcome of ['no_response', 'uncertain'] as const) {
      const trials = fixture()
      for (const { payload: p } of trials) {
        p.outcome = outcome
        p.errorKind = null
        p.acceptedReading = null
      }
      const result = score(trials)
      expect(result.qualityFlags.noOralResponses).toBe(true)
      expect(result.metrics).toMatchObject({
        acceptedRate: null,
        errorCount: 0,
        countableCount: outcome === 'uncertain' ? 0 : 6,
      })
    }
    const seen = fixture()
    for (const row of seen) row.payload.background.priorForm = 'seen'
    expect(score(seen).qualityFlags.previouslyExposed).toBe(true)
  })
  it('rejects incomplete, practice, switched material, unregistered readings, contradictions and changes to background', () => {
    const mutations: Array<(v: ReturnType<typeof fixture>) => unknown> = [
      (v) => v.pop(),
      (v) => v.reverse(),
      (v) => {
        v[1].payload.itemId = practices['g1-2'][0].id
      },
      (v) => {
        v[0].payload.form = 'B'
      },
      (v) => {
        v[0].payload.acceptedReading = 70
      },
      (v) => {
        v[2].payload.errorKind = null
      },
      (v) => {
        v[1].payload.acceptedReading = null
      },
      (v) => {
        v[4].payload.background.mandarinExposure = 'unknown'
      },
    ]
    for (const change of mutations) {
      const trials = fixture()
      change(trials)
      expect(() => score(trials)).toThrow(CognitiveScoringInputError)
    }
  })
  it('freezes professional and popular R3 reading, available denominator, uncertainty, and withholding when no reading can be heard', () => {
    const e = executionEntries[0],
      def = buildCognitiveV2TaskDefinition(e),
      r = score()
    const input = {
      testType: e.testType,
      engineVersion: e.engineVersion,
      scoringVersion: e.scoringVersion,
      configVersion: configVersionFor(config.gradeBand, config.form),
      config,
      protocolSignature: 'test',
      profile: 'experience' as const,
      definition: def.report,
      participantPresentation: participantPresentations[0],
      metrics: r.metrics,
      metricDefinitions: def.metrics,
      qualityDefinitions: def.quality,
      score: {
        metrics: r.metrics,
        quality: buildQualityAssessment({ flags: r.qualityFlags, definitions: def.quality }),
        audit: { trialCount: 6, scorerVersion: e.scoringVersion },
      },
    }
    const report = projectThreeLayerReport(input)
    expect(report.reading?.feedback.summary).toContain('60%')
    expect(report.reading?.professional?.metrics.some((m) => m.key === 'noResponseCount')).toBe(true)
    expect(report.reading?.professional?.metrics.some((m) => m.key === 'uncertainCount')).toBe(true)
    expect(
      projectThreeLayerReport({
        ...input,
        score: {
          ...input.score,
          quality: buildQualityAssessment({ flags: { noOralResponses: true }, definitions: def.quality }),
        },
      }).headline,
    ).toEqual([])
  })
})
