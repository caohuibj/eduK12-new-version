import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  answerFor,
  conditions,
  formalItems,
  practiceItems,
  type Item,
} from '../../modules/cognitive/tasks/mandarinphonology/protocol'
import bank from '../../modules/cognitive/tasks/mandarinphonology/bank.json'
import { score } from '../../modules/cognitive/tasks/mandarinphonology/scorer'
import { trialSchema, type Config, type Trial } from '../../modules/cognitive/tasks/mandarinphonology/schema'

const dir = resolve('../frontend/src/modules/cognitive/tasks/mandarinphonology')
const config: Config = { totalTrials: 9, report: { reportVersion: '3.0.0', referenceMode: 'none' } }
const randomSeed = 'school-golden'
function rows() {
  return formalItems(randomSeed, 9).map((i, trialIndex) => ({
    trialIndex,
    payload: {
      itemId: i.id,
      response: answerFor(i),
      completedPlays: 1,
      audible: true,
      interrupted: false,
      responseMs: 510,
      input: 'pointer',
      homeSpeech: 'mixed',
      pinyin: 'learning',
    } as Trial,
  }))
}
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
describe('普通话音韵意识材料与权威判分', () => {
  it('derives all 30 keys independently from phoneme annotations, without extraneous odd features', () => {
    const oracle = {
      rime: [1, 2, 3, 1, 2, 3, 1, 2, 3],
      tone: [2, 3, 1, 2, 3, 1, 2, 3, 1],
      onset: [3, 1, 2, 3, 1, 2, 3, 1, 2],
    }
    expect(practiceItems.map(answerFor)).toEqual([3, 1, 2])
    for (const item of [...practiceItems, ...(bank.formal as Item[])]) {
      if (!item.id.startsWith('practice'))
        expect(answerFor(item)).toBe(oracle[item.condition][Number(item.id.slice(-2)) - 1])
      const features = item.tokens.map((s) => /^(zh|ch|sh|[bpmfdtnlgkhjqxrzcs])([a-z]+)([1-4])$/.exec(s)!)
      for (const [i, c] of ['onset', 'rime', 'tone'].entries()) {
        const distinct = new Set(features.map((f) => f[i + 1])).size
        expect(distinct === 2).toBe(c === item.condition)
      }
    }
    expect(JSON.parse(readFileSync(resolve(dir, 'bank.json'), 'utf8'))).toEqual(bank)
    expect(readFileSync(resolve(dir, 'protocol.ts'), 'utf8')).toBe(
      readFileSync(resolve('src/modules/cognitive/tasks/mandarinphonology/protocol.ts'), 'utf8'),
    )
    for (const n of [9, 18, 27]) {
      const all = formalItems(randomSeed, n)
      expect(new Set(all.map((x) => x.id)).size).toBe(n)
      expect(all).not.toEqual(formalItems('different', n))
      for (let k = 0; k < n; k += 9)
        for (const c of conditions)
          expect(
            all
              .slice(k, k + 9)
              .filter((x) => x.condition === c)
              .map(answerFor)
              .sort(),
          ).toEqual([1, 2, 3])
    }
  })
  it('decodes all frozen WAVs; verifies every individual syllable and inter-syllable silence against their audited PCM identities', () => {
    const a = JSON.parse(readFileSync(resolve(dir, 'audio/audit.json'), 'utf8'))
    const stimuli = [...bank.formal, ...bank.practice, { id: 'sound-check', tokens: ['ma1'] }]
    expect(Object.keys(a.clips)).toHaveLength(stimuli.length)
    const cueTexts: Record<string, string> = { rime: '请听后面', tone: '请听声调', onset: '请听开头' }
    expect(Object.keys(a.guides)).toHaveLength(6)
    for (const [key, expected] of Object.entries(a.guides) as Array<
      [string, { sha256: string; pcmSha256: string; frames: number }]
    >) {
      const guide = readFileSync(resolve(dir, 'audio', key + '.wav'))
      expect(sha(guide)).toBe(expected.sha256)
      expect(sha(guide.subarray(44))).toBe(expected.pcmSha256)
      expect(guide.readUInt32LE(24)).toBe(22050)
      expect(guide.length - 44).toBe(2 * expected.frames)
    }
    const tripletHashes = Object.keys(a.clips)
      .filter((key) => key !== 'sound-check')
      .sort()
      .map((key) => key + ':' + a.clips[key].tripletPcmSha256)
    expect(sha(Buffer.from(tripletHashes.join('\n')))).toBe(
      '3c342e2b856a83e93444cea0b52f82f68aac3d7a942b042ce21937ae5af5934d',
    )
    for (const item of stimuli) {
      const wav = readFileSync(resolve(dir, 'audio', item.id + '.wav'))
      expect(sha(wav)).toBe(a.clips[item.id].sha256)
      expect(wav.toString('ascii', 0, 4)).toBe('RIFF')
      expect(wav.toString('ascii', 8, 12)).toBe('WAVE')
      expect([
        wav.readUInt16LE(20),
        wav.readUInt16LE(22),
        wav.readUInt32LE(24),
        wav.readUInt16LE(34),
      ]).toEqual([1, 1, 22050, 16])
      const pcm = wav.subarray(44)
      expect(pcm.length).toBe(a.clips[item.id].frames * 2)
      const entry = a.clips[item.id]
      let segment = 0
      if ('condition' in item) {
        const cueId = 'cue-' + item.condition
        expect(entry.cueId).toBe(cueId)
        expect(a.guides[cueId].text).toBe(cueTexts[String(item.condition)])
        expect(sha(pcm.subarray(0, entry.cueFrames * 2))).toBe(a.guides[cueId].pcmSha256)
        expect(entry.tripletStartFrame - entry.cueFrames).toBe(15435)
        segment = entry.tripletStartFrame * 2
        expect(pcm.subarray(entry.cueFrames * 2, segment).every((byte) => byte === 0)).toBe(true)
        expect(sha(pcm.subarray(segment))).toBe(entry.tripletPcmSha256)
      }
      let pos = segment + 1102 * 2
      for (const [n, token] of item.tokens.entries()) {
        if (n) {
          const gap = pcm.subarray(pos, pos + a.gapSamples * 2)
          expect(gap.every((b) => b === 0)).toBe(true)
          pos += gap.length
        }
        const io = a.syllables[token],
          part = pcm.subarray(pos, pos + io.frames * 2)
        pos += part.length
        expect(sha(part)).toBe(io.pcmSha256)
        let sum = 0,
          peak = 0
        for (let p = 0; p < part.length; p += 2) {
          const sample = part.readInt16LE(p) / 32768
          sum += sample ** 2
          peak = Math.max(peak, Math.abs(sample))
        }
        expect(20 * Math.log10(peak)).toBeCloseTo(io.peakDbfs, 1)
        expect(10 * Math.log10(sum / io.frames)).toBeCloseTo(-21.41, 1)
        const [f, m, l] = io.f0ThirdsHz
        expect(
          {
            1: Math.max(f, m, l) - Math.min(f, m, l) < 9,
            2: l - f > 29,
            3: Math.min(f, l) - m > 9,
            4: f - l > 38,
          }[Number(token.slice(-1)) as 1 | 2 | 3 | 4],
        ).toBe(true)
      }
      expect(pcm.length - pos).toBe(1544 * 2)
    }
  })
  it('distinguishes all-wrong, absent audible trials and partial coverage; background and speed never add points', () => {
    const trials = rows()
    for (const t of trials) {
      if (t.payload.itemId.startsWith('tone'))
        Object.assign(t.payload, {
          response: null,
          completedPlays: 0,
          audible: false,
          input: null,
          responseMs: null,
        })
      if (t.payload.itemId.startsWith('rime'))
        t.payload.response = ((t.payload.response! % 3) + 1) as 1 | 2 | 3
    }
    const result = score({ config, randomSeed, trials })
    expect(result.metrics).toMatchObject({
      validCount: 6,
      rimeAccuracy: 0,
      rimeCount: 3,
      onsetAccuracy: 1,
      toneAccuracy: null,
      toneCount: 0,
    })
    expect(result.qualityFlags).toMatchObject({ unclear: true, incomplete: true, noValid: false })
    const another = trials.map((t) => ({
      ...t,
      payload: {
        ...t.payload,
        homeSpeech: 'other' as const,
        pinyin: 'unspecified' as const,
        responseMs: t.payload.responseMs === null ? null : 9000,
      },
    }))
    expect(score({ config, randomSeed, trials: another })).toEqual(result)
    const all = trials.map((t) => ({
      ...t,
      payload: {
        ...t.payload,
        response: null,
        responseMs: null,
        input: null,
        completedPlays: 0,
        interrupted: true,
        audible: false,
      },
    }))
    expect(score({ config, randomSeed, trials: all }).qualityFlags.noValid).toBe(true)
    expect(() => score({ config, randomSeed: 'another-seed', trials })).toThrow('frozen stimulus')
    expect(trialSchema.safeParse({ ...rows()[0].payload, completedPlays: 0 }).success).toBe(false)
    expect(trialSchema.safeParse({ ...rows()[0].payload, correct: true }).success).toBe(false)
  })
})
