import { describe, it, expect } from 'vitest'
import fixture from '../../modules/cognitive/tasks/dotratiocomparison/fixtures/1.0.0-1.0.0.json'
import { dotPlan, ratios, areaConditions } from '../../modules/cognitive/tasks/dotratiocomparison/protocol'
import { score } from '../../modules/cognitive/tasks/dotratiocomparison/scorer'
import { trialSchema, configSchema } from '../../modules/cognitive/tasks/dotratiocomparison/schema'
import { executionEntries } from '../../modules/cognitive/tasks/dotratiocomparison/package'
import { participantPresentations } from '../../modules/cognitive/tasks/dotratiocomparison/participant-presentation'
import { buildCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { projectThreeLayerReport } from '../../modules/cognitive/v2/report'
import { runAuthoritativeScorer } from '../../modules/cognitive/v2/authoritative-scorer'
import { createSessionConfigSnapshot } from '../../modules/cognitive/v2/session-snapshot'
import { createTrialEnvelope } from '../../modules/cognitive/v2/trial-envelope'
import { computeProtocolSignature } from '../../modules/cognitive/v2/canonical'
const input = fixture.cases[0].input,
  config = configSchema.parse(input.config),
  randomSeed = input.randomSeed
const trials = input.trials.map((t) => ({ ...t, payload: trialSchema.parse(t.payload) }))
describe('双点阵独立观察与计分', () => {
  it('agrees with the independent mixed 24-cell worksheet', () => {
    expect(score({ config, trials, randomSeed })).toEqual(fixture.cases[0].expected)
    expect(() => score({ config, trials: [], randomSeed })).toThrow('Expected 24 formal records, received 0')
    expect(() => score({ config, trials: [trials[1], trials[0], ...trials.slice(2)], randomSeed })).toThrow(
      'Unexpected frozen array',
    )
  })
  it('balances ratios, side, total ink, radius and occupied extent across seeds and profiles', () => {
    for (const seed of ['a', 'b', 'c', 'x', 'student'])
      for (const n of [24, 48, 72]) {
        const rows = dotPlan(seed, n)
        for (const ratio of ratios)
          for (const area of areaConditions) {
            const cell = rows.filter((s) => s.ratio === ratio && s.area === area)
            expect(cell.filter((s) => s.moreSide === 'left')).toHaveLength(n / 24)
            expect(cell.filter((s) => s.moreSpread)).toHaveLength(n / 24)
          }
        for (const s of rows) {
          const many = s[s.moreSide],
            few = s[s.moreSide === 'left' ? 'right' : 'left']
          const ratio = few.length / many.length
          expect(ratio).toBeCloseTo({ half: 0.5, twoThirds: 2 / 3, threeQuarters: 0.75 }[s.ratio])
          const area = (p: typeof many) => p.reduce((sum, x) => sum + x.r * x.r * Math.PI, 0),
            totalRatio = area(many) / area(few)
          if (s.area === 'sameArea') expect(totalRatio).toBeCloseTo(1, 10)
          if (s.area === 'reverseArea') expect(totalRatio).toBeLessThan(1)
          if (s.area === 'sameSize') expect(many[0].r).toBe(few[0].r)
          if (s.area === 'largerDots') expect(many[0].r).toBeGreaterThan(few[0].r)
          const span = (p: typeof many) => Math.max(...p.map((x) => x.x)) - Math.min(...p.map((x) => x.x))
          expect(span(many) > span(few)).toBe(s.moreSpread)
          expect(many.length / span(many) ** 2 > few.length / span(few) ** 2).toBe(!s.moreSpread)
          for (const group of [many, few])
            for (const [i, d] of group.entries()) {
              if (
                d.x - d.r < 0 ||
                d.y - d.r < 0 ||
                d.x + d.r > 128 ||
                d.y + d.r > 128 ||
                group.slice(i + 1).some((p) => Math.hypot(p.x - d.x, p.y - d.y) < p.r + d.r)
              )
                throw Error('Overlapping or clipped disk')
            }
        }
      }
  })
  it('withholds unanswered conditions and all-missed ability estimates but retains mixed denominators', () => {
    const all = trials.map((t) => ({
      ...t,
      payload: trialSchema.parse({
        ...t.payload,
        interrupted: false,
        premature: false,
        maxFrameGapMs: 17,
        response: null,
        input: null,
        endAtMs: t.payload.hiddenAtMs! + 4000,
      }),
    }))
    const empty = score({ config, randomSeed, trials: all })
    expect(empty.qualityFlags.noChoices).toBe(true)
    expect(empty.metrics).toMatchObject({
      validCount: 24,
      answeredCount: 0,
      omissions: 24,
      accuracy: null,
      halfAccuracy: null,
      sameAreaAccuracy: null,
    })
    const definition = buildCognitiveV2TaskDefinition(executionEntries[0])
    const session = createSessionConfigSnapshot({
      definition,
      configVersion: '1.0.0',
      config,
      frozenAt: new Date('2026-01-01'),
    })
    const authoritative = runAuthoritativeScorer({
      definition,
      session,
      randomSeed,
      trials: all.map((t) =>
        createTrialEnvelope({
          trialIndex: t.trialIndex,
          payload: t.payload,
          phase: 'test',
          startedAtPerfMs: t.payload.fixationAtMs,
          endedAtPerfMs: t.payload.endAtMs,
        }),
      ),
    })
    const report = projectThreeLayerReport({
      ...fixture.identity,
      configVersion: '1.0.0',
      profile: 'experience',
      protocolSignature: computeProtocolSignature(definition.protocol),
      definition: definition.report,
      score: authoritative,
      metrics: authoritative.metrics,
      metricDefinitions: definition.metrics,
      qualityDefinitions: definition.quality,
      participantPresentation: participantPresentations[0],
    })
    expect(report.reading?.interpretation.state).toBe('withheld')
    const visible = [...report.headline, ...report.user, ...report.detail]
    expect(visible).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'validCount', value: 24 }),
        expect.objectContaining({ key: 'omissions', value: 24 }),
      ]),
    )
    expect(visible.some((v) => v.key.toLowerCase().includes('accuracy'))).toBe(false)
    const chosen = all.map((t, i) =>
      i !== 0
        ? t
        : {
            ...t,
            payload: trialSchema.parse({
              ...t.payload,
              response: 'left',
              input: 'keyboard',
              endAtMs: t.payload.hiddenAtMs! + 350,
            }),
          },
    )
    const mixed = score({ config, randomSeed, trials: chosen })
    expect(mixed.metrics).toMatchObject({
      answeredCount: 1,
      omissions: 23,
      halfAccuracy: 1 / 8,
      twoThirdsAccuracy: null,
      threeQuartersAccuracy: null,
      largerDotsAccuracy: 1 / 6,
      accuracy: 1 / 24,
    })
    expect(mixed.qualityFlags.noChoices).toBe(false)
  })
  it('rejects impossible timelines and keeps zero denominators null', () => {
    expect(
      trialSchema.safeParse({
        ...trials[0].payload,
        interrupted: false,
        response: null,
        endAtMs: trials[0].payload.hiddenAtMs! + 30,
      }).success,
    ).toBe(false)
    const bad = trials.map((t) => ({
      ...t,
      payload: { ...t.payload, response: null, input: null, interrupted: true },
    }))
    expect(score({ config, randomSeed, trials: bad }).metrics).toMatchObject({
      validCount: 0,
      accuracy: null,
      halfAccuracy: null,
      medianExposureMs: null,
    })
  })
})
