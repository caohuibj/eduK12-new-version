import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { expect, it, describe } from 'vitest'
import { score as tap } from '../../modules/cognitive/tasks/rhythmtapping/score'
import { score as reach } from '../../modules/cognitive/tasks/rotationadapt/score'
import { score as flash } from '../../modules/cognitive/tasks/soundflash/score'
import { score as motor } from '../../modules/cognitive/tasks/motorretention/score'
const sample = (k: string) =>
  JSON.parse(readFileSync(resolve('src/modules/cognitive/tasks', k, 'fixtures/1.0.0-1.0.0.json'), 'utf8'))
    .cases[0].input
const common = {
  station: 'LAB-QA',
  record: 'synthetic calibration example',
  measuredOn: '2026-11-29',
  equipment: 'synthetic fixture',
}
describe('independent instrument records', () => {
  it('applies the signed direction of input and audio offsets only to a matched clock basis and station', () => {
    const data = sample('rhythmtapping'),
      row = data.trials[0].payload
    expect(tap(data).metrics.calibratedAsynchronyMs).toBeNull()
    data.config.calibration = {
      ...common,
      kind: 'keyboard_audio',
      sampleRate: 48000,
      basis: 'output-timestamp',
      audioResidualMs: 2,
      keyEventLagMs: 3,
    }
    expect(() => tap(data)).toThrow('施测台')
    row.station = common.station
    expect(tap(data)).toMatchObject({
      metrics: { estimatedAsynchronyMs: 20, calibratedAsynchronyMs: 15 },
      qualityFlags: { unverifiedDevice: false },
    })
    row.clock.estimate = 'context-clock'
    expect(tap(data).metrics.calibratedAsynchronyMs).toBeNull()
  })
  it('does not bridge missed silent beats, duplicate responses, or accept a hidden-window run', () => {
    const d = sample('rhythmtapping'),
      r = d.trials[0].payload
    r.taps.splice(10, 1)
    expect(tap(d).metrics.intervalCount).toBe(5)
    r.taps.splice(3, 0, r.taps[2] + 1)
    expect(tap(d).metrics.extraTaps).toBe(1)
    r.status = 'interrupted'
    expect(tap(d).qualityFlags.noValid).toBe(true)
  })
  it('matches pointer geometry to the apparatus calibration and excludes a path starting off centre', () => {
    const d = sample('rotationadapt'),
      r = d.trials[0].payload
    d.config.calibration = { ...common, kind: 'pointer', pointer: 'mouse', radiusPx: 140, maxPointErrorPx: 1.2 }
    r.station = common.station
    expect(reach(d).metrics.rigPointErrorPx).toBe(1.2)
    r.radiusPx = 130
    expect(reach(d).metrics.rigPointErrorPx).toBeNull()
    r.moves[0].points[0][1] = 0.5
    expect(reach(d).qualityFlags.noValid).toBe(true)
  })
  it('keeps optical estimates and external corrections distinct and excludes timing faults from their own cell', () => {
    const d = sample('soundflash'),
      r = d.trials[0].payload
    d.config.calibration = {
      ...common,
      kind: 'audio_visual',
      sampleRate: 48000,
      basis: 'output-timestamp',
      audioResidualMs: 4,
      displayResidualMs: 7,
    }
    r.station = common.station
    expect(flash(d)).toMatchObject({
      metrics: { estimatedVisualMinusAudioMs: 12, calibratedVisualMinusAudioMs: 15 },
    })
    const row = r.events.find((x: { flashes: number; beeps: number }) => x.flashes === 1 && x.beeps === 2)
    row.visual[0].off += 80
    expect(flash(d)).toMatchObject({ metrics: { timingExcluded: 1, oneTwoCount: 1 } })
  })
  it('withholds retention and transfer on a missing or early return and preserves first-day skill learning', () => {
    const d = sample('motorretention')
    d.trials[1].payload.intervalMs = 3600000
    expect(motor(d)).toMatchObject({
      metrics: { trainingGain: 3, retentionChange: null, transferDifference: null },
    })
    d.trials[1].payload = { visit: 2, status: 'no_return', intervalMs: null, bouts: [] }
    expect(motor(d).metrics.returnErrorRate).toBeNull()
  })
})
