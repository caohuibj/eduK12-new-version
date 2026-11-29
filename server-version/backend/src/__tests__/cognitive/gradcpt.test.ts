import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { GRAD_ASSETS } from '../../modules/cognitive/tasks/gradcpt/assets'
import { configFor, formalPlan, type Block } from '../../modules/cognitive/tasks/gradcpt/protocol'
import { score } from '../../modules/cognitive/tasks/gradcpt/scorer'
import { CognitiveScoringInputError } from '../../modules/cognitive/cognitive.types'
import { createTrialEnvelope } from '../../modules/cognitive/v2/trial-envelope'
import { FINAL_SUBMISSION_MAX_BYTES, assertSubmissionPayloadSize } from '../../services/instrumentFinalSubmit'
import fx from '../../modules/cognitive/tasks/gradcpt/fixtures/1.0.0-1.0.0.json'
import { executionEntries } from '../../modules/cognitive/tasks/gradcpt/package'
import { participantPresentations } from '../../modules/cognitive/tasks/gradcpt/participant-presentation'
import { buildCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { buildQualityAssessment } from '../../modules/cognitive/v2/quality'
import { projectThreeLayerReport } from '../../modules/cognitive/v2/report'
const seed = 'grad-gold',
  config = configFor('experience')
const base = () => structuredClone(fx.cases[0].input.trials[0].payload) as Block
const run = (b: Block) => score({ config, randomSeed: seed, trials: [{ trialIndex: 0, payload: b }] })
describe('gradCPT frozen scoring', () => {
  it('checks SHA-256 on all 20 original pictures and the boundary image', () => {
    const dir = path.resolve(process.cwd(), '../frontend/src/modules/cognitive/tasks/gradcpt/assets')
    expect(GRAD_ASSETS).toHaveLength(21)
    for (const a of GRAD_ASSETS)
      expect(
        createHash('sha256')
          .update(readFileSync(path.join(dir, a.file)))
          .digest('hex'),
      ).toBe(a.sha256)
  })
  it('reproduces manual rates and separates variability from the mean in a verified event series', () => {
    const b = base()
    expect(run(b)).toEqual(fx.cases[0].expected)
    const plan = formalPlan(config, seed),
      cities = plan.filter((s) => s.kind === 'city')
    const first = cities[0].index,
      second = cities[1].index
    // Omit all but two city responses at actual painted 87.5% and 93.75%.
    b.events = b.events.filter((e) => e.slotIndex === first || e.slotIndex === second)
    b.stages[second].framesUs.push(750000)
    for (const e of b.events)
      if (e.slotIndex === second) {
        e.atMs += 50
        e.opacity = 0.9375
      }
    const r = run(b)
    expect(r.metrics).toMatchObject({ rtCount: 2, medianRtMs: 725, omissionCount: 88, falseAlarmCount: 0 })
    expect(r.metrics.rtSdMs).toBeCloseTo(Math.sqrt(1250))
    expect(r.metrics.rtCv).toBeCloseTo(Math.sqrt(1250) / 725)
  })
  it('rejects unpainted responses, partial sequences falsely labeled complete, or a changed material identity', () => {
    const b = base()
    b.events[0].opacity = 0.3
    expect(() => run(b)).toThrow(CognitiveScoringInputError)
    const shorter = base()
    shorter.stages.pop()
    expect(() => run(shorter)).toThrow(CognitiveScoringInputError)
    expect(() =>
      score({
        config: { ...config, materialVersion: 'unreviewed' as never },
        randomSeed: seed,
        trials: [{ trialIndex: 0, payload: base() }],
      }),
    ).toThrow(CognitiveScoringInputError)
  })
  it('accepts either actually displayed neighboring frame for a quantized input/paint tie', () => {
    for (const beforePaint of [true, false]) {
      const b = base(),
        slot = b.events[0].slotIndex
      // The manual fixture has successive paints at 600 and 700 ms. A handler at
      // exactly 700 ms can run before or after that paint with equal performance.now().
      const e = b.events[0]
      expect(b.stages[slot].framesUs).toEqual([0, 200000, 400000, 600000, 700000])
      e.opacity = beforePaint ? 0.75 : 0.875
      expect(() => run(b)).not.toThrow()
      e.opacity = 0.5
      expect(() => run(b)).toThrow(CognitiveScoringInputError)
      e.atMs += 0.1
      e.opacity = 0
      if (b.events[1].atMs < e.atMs) b.events[1].atMs = e.atMs
      expect(() => run(b)).toThrow(CognitiveScoringInputError)
    }
  })
  it('supports the actual 300-picture research configuration and high-refresh paint logs inside the shared FINAL byte budget', () => {
    const c = configFor('research'),
      plan = formalPlan(c, 'full-hz')
    const frames = Array.from({ length: 240 }, (_, i) => Math.round((i * 800000) / 240))
    const b: Block = {
      phase: 'test',
      startUs: 0,
      endUs: plan.length * 800000,
      status: 'complete',
      stopReason: null,
      stages: plan.map((_, i) => ({
        startUs: i * 800000,
        endUs: (i + 1) * 800000,
        framesUs: i + 1 === plan.length ? [...frames, 800000] : [...frames],
      })),
      events: [],
    }
    for (const p of plan.filter((p) => p.kind === 'city')) {
      const atMs = p.index * 800 + 700
      b.events.push(
        {
          atMs,
          slotIndex: p.index,
          opacity: 0.875,
          type: 'down',
          token: 'key:Space',
          input: 'keyboard',
          repeat: false,
          primary: true,
        },
        {
          atMs: atMs + 1,
          slotIndex: p.index,
          opacity: 0.875,
          type: 'up',
          token: 'key:Space',
          input: 'keyboard',
          repeat: false,
          primary: true,
        },
      )
    }
    const envelope = createTrialEnvelope({
      phase: 'test',
      trialIndex: 0,
      startedAtPerfMs: 0,
      endedAtPerfMs: b.endUs / 1000,
      payload: b,
    })
    expect(() =>
      assertSubmissionPayloadSize({ trials: [envelope] }, FINAL_SUBMISSION_MAX_BYTES.cognitive),
    ).not.toThrow()
    expect(
      score({ config: c, randomSeed: 'full-hz', trials: [{ trialIndex: 0, payload: b }] }).metrics,
    ).toMatchObject({ goCount: 268, noGoCount: 32, hitCount: 268, missingCount: 0 })
  })
  it('renders the actual three-layer R3 summary and withholds interrupted interpretations', () => {
    const e = executionEntries[0],
      def = buildCognitiveV2TaskDefinition(e),
      r = run(base())
    const input = {
      testType: e.testType,
      engineVersion: e.engineVersion,
      scoringVersion: e.scoringVersion,
      configVersion: '1.0.0',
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
        audit: { trialCount: 1, scorerVersion: e.scoringVersion },
      },
    }
    expect(projectThreeLayerReport(input).reading?.feedback.summary).toContain('90')
    expect(
      projectThreeLayerReport({
        ...input,
        score: {
          ...input.score,
          quality: buildQualityAssessment({ flags: { interrupted: true }, definitions: def.quality }),
        },
      }).headline,
    ).toEqual([])
  })
})
