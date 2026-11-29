import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { score as voiceScore } from '../../modules/cognitive/tasks/voiceemotion/score'
import { score as namingScore } from '../../modules/cognitive/tasks/rapidnaming/score'
import { score as ideasScore } from '../../modules/cognitive/tasks/alternativeuses/score'
import { score as storyScore } from '../../modules/cognitive/tasks/picturenarration/score'
import { reviewedOralIdentity } from '../../modules/cognitive/tasks/hanziwordreading/administration'
import { schoolMaterials } from '../../modules/cognitive/school-performance/config'
function golden(key: string) {
  return JSON.parse(
    readFileSync(resolve('src/modules/cognitive/tasks', key, 'fixtures/1.0.0-1.0.0.json'), 'utf8'),
  ).cases[0].input
}
describe('frozen synthetic stimulus material', () => {
  it.each([
    ['mandarinstory/audio', 'audit.json', '.mp3', 21],
    ['voiceemotion/audio', 'assets.json', '.mp3', 64],
    ['faceidentity/portraits', 'assets.json', '.webp', 132],
  ] as const)('checks every bundled file in %s', (path, manifest, extension, count) => {
    const base = resolve('../frontend/src/modules/cognitive/tasks', path)
    const entries = Object.entries<string | { sha256: string }>(
      JSON.parse(readFileSync(resolve(base, manifest), 'utf8')),
    )
    expect(entries).toHaveLength(count)
    for (const [id, asset] of entries)
      expect(
        createHash('sha256')
          .update(readFileSync(resolve(base, id + extension)))
          .digest('hex'),
      ).toBe(typeof asset === 'string' ? asset : asset.sha256)
  })
  it('withholds a block claiming playback before the minimum clip length', () => {
    const input = golden('voiceemotion'),
      event = input.trials[0].payload.events[0]
    event.responded = event.shown + 10
    event.ended = event.shown + 11
    expect(voiceScore(input)).toMatchObject({
      metrics: { validBlocks: 0, excludedBlocks: 1, calmRate: null },
      qualityFlags: { noValid: true },
    })
  })
})
describe('observed performance records', () => {
  it.each(Object.keys(schoolMaterials))('requires a reviewed identity and frozen material for %s', (key) => {
    const input = golden(key)
    const v = {
      testType: key,
      engineVersion: '1.0.0',
      scoringVersion: '1.0.0',
      configVersion: '1.0.0',
      config: input.config,
    }
    expect(reviewedOralIdentity(v)).toBe(true)
    expect(reviewedOralIdentity({ ...v, configVersion: '2' })).toBe(false)
    expect(reviewedOralIdentity({ ...v, config: { ...input.config, stimulusSetVersion: 'other' } })).toBe(false)
  })
  it('keeps unresolved pages out of the naming rate denominator', () => {
    const data = golden('rapidnaming')
    data.trials[0].payload.marks[0] = 'uncertain'
    expect(namingScore(data)).toMatchObject({
      metrics: { uncertain: 1, validSheets: 0, elapsedMs: null, correctlyNamedPerSecond: null },
    })
  })
  it('excludes works missing independent scoring and self-duplicated pseudonyms', () => {
    const data = golden('picturenarration')
    data.trials[0].payload.ratings[1].code = 'qa-a'
    expect(() => storyScore(data)).toThrow('两份不同盲评')
  })
  it('requires the full generation interval before scoring ideas or confirming no response', () => {
    const data = golden('alternativeuses'),
      row = data.trials[0].payload
    row.elapsedMs = 40000
    expect(() => ideasScore(data)).toThrow('固定时间预算')
    Object.assign(row, { status: 'no_response', sample: '', ratings: [] })
    expect(() => ideasScore(data)).toThrow('固定时间预算')
    row.status = 'interrupted'
    expect(ideasScore(data)).toMatchObject({
      metrics: { interrupted: 1, fluency: null },
      qualityFlags: { noValid: true },
    })
  })
})
