import { createHash } from 'node:crypto'
import { calibrationFacts, renderFacts, enumerationPlan, type EnumerationConfig } from '../protocol'
import type { FormalRecord } from '../schema'

/** Deterministic synthetic observation. The matcher independently regenerates truth and checks it. */
export function enumerationRecord(config: EnumerationConfig, seed: string, index: number, offset = 0, interrupted = false): FormalRecord {
  const plan = { ...enumerationPlan(config, seed, index), phase: 'test' as const }
  const start = 3000 * index
  const answer = plan.targetValue + offset
  const settings = { referenceMm: 50 as const, referenceCssPx: 190, viewingDistanceMm: 400, viewportWidthCssPx: 820, viewportHeightCssPx: 1180, devicePixelRatio: 2, visualViewportScale: 1 }
  const hash = (facts: (string | number)[]) => createHash('sha256').update(JSON.stringify(facts)).digest('hex')
  const calibrationReference = hash(calibrationFacts(settings))
  return {
    phase: 'test', plan, recordOrigin: 'live', startedAtPerfMs: start, stimulusOnsetPerfMs: start + 1000,
    maskOnsetPerfMs: start + 1050, responseStartedAtPerfMs: start + 2050,
    confirmedAtPerfMs: interrupted ? null : start + 2500, endedAtPerfMs: start + 2500,
    responseValue: interrupted ? null : answer, responseInput: interrupted ? null : 'keyboard',
    sliderChanges: interrupted ? [] : [{value: answer, atPerfMs: start + 2200, input: 'keyboard'}],
    prematureInputs: 0, timedOut: false, interruptions: interrupted ? ['window_blur'] : [],
    timingFacts: { source: 'client_reported', stimulusFrameCount: 3, maskFrameCount: 60, stimulusMaxFrameGapMs: 17, maskMaxFrameGapMs: 17, incomplete: false, overflow: false },
    calibrationReference, renderedStimulusReference: hash(renderFacts(config, seed, calibrationReference)),
    display: { ...settings,
      stimulusSeed: JSON.stringify([seed, config.stimulusRecipe.id, 'test', index, 'test-' + index]) },
  }
}
