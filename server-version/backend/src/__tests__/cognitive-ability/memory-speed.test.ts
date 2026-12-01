import { advanceNativeAssociationDelivery } from '../../modules/cognitive-ability/memory-speed/association-delivery'
import type { ControlledMemorySpeedCommand } from '../../modules/cognitive-ability/memory-speed/checkpoint'
import { describe, expect, it, vi } from 'vitest'
import { advanceControlledMemorySpeedState, controlledMemorySpeedCommandSchema } from '../../modules/cognitive-ability/memory-speed/checkpoint'
import { advanceControlledAssociationState, controlledAssociationTranscriptSchema } from '../../modules/cognitive-ability/memory-speed/association-checkpoint'
import { encryptCompactField, decryptCompactField } from '../../modules/assessment-runtime/compact-field-codec'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import {
  activeAssociationPhases, advanceAssociationPhase, assertMemorySpeedEvidence, assertMemorySpeedPreflight,
  compileMemorySpeedForm, createMemorySpeedProtocol, generateAuditoryMemoryCandidates, memorySpeedStatuses,
  projectMemorySpeedStep, scoreMemorySpeed, startAssociationPhases,
  type MemorySpeedForm, type MemorySpeedProtocolInput, type MemorySpeedTaskId,
} from '../../modules/cognitive-ability/memory-speed'

const protocol = (taskId: MemorySpeedTaskId, mode: string, ageBand: MemorySpeedProtocolInput['ageBand'] = 'A2'): MemorySpeedProtocolInput => ({
  taskId, mode, ageBand, deviceProfile: 'fixture-device', protocolVersion: '1.0.0', scoringVersion: '1.0.0',
})
const base = (itemId: string) => ({ itemId, familyId: itemId, stimulusHash: canonicalHash(itemId) })
const mapping = Array.from({ length: 6 }, (_, digit) => ({ digit, symbol: 'symbol-' + digit }))
const formal = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => base(prefix + '-f-' + index))
const practice = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => base(prefix + '-p-' + index))
const audio = {
  locale: 'cmn-Hans-CN', version: 'fixture-1', sampleRateHz: 24_000, normalizedLoudnessLufs: -18,
  blindReviewEvidenceHashes: ['b'.repeat(64), 'c'.repeat(64)],
  assets: [...Array.from({ length: 10 }, (_, digit) => digit), ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(token => ({
    token, assetId: 'fixture-audio-' + token, durationMs: 550, sha256: canonicalHash(['fixture', token]),
  })),
}
const fixed = { deviceProfile: 'fixture-device', evidenceSha256: 'a'.repeat(64) }

function compile(taskId: MemorySpeedTaskId, mode: string, ageBand?: MemorySpeedProtocolInput['ageBand']): MemorySpeedForm {
  const config = protocol(taskId, mode, ageBand)
  const { design, runRequirements } = createMemorySpeedProtocol(config)
  const identifiers = { protocol: config, bankVersion: 'fixture-bank', formVersion: 'fixture-form', deviceTiming: fixed }
  if (runRequirements.audio) {
    return compileMemorySpeedForm({
      ...identifiers, audioManifest: audio, ...generateAuditoryMemoryCandidates({ protocol: config, seed: 'fixed-test', candidatePrefix: taskId }),
    })
  }
  switch (taskId) {
    case 'T17': {
      const visual = (item: ReturnType<typeof base>, size: number) => {
        const sequence = Array.from({ length: size }, (_, index) => item.itemId + '-target-' + index)
        const foil = sequence.map((_, index) => item.itemId + '-foil-' + index)
        return { ...item, kind: 'visual-sequence', sequence, responsePool: [...foil, ...sequence] }
      }
      const sizes = design.fixedLengths.flatMap(length => Array<number>(design.trialsPerLength!).fill(length))
      return compileMemorySpeedForm({ ...identifiers, practice: practice(taskId, 2).map(item => visual(item, sizes[0])),
        items: formal(taskId, sizes.length).map((item, index) => visual(item, sizes[index])) })
    }
    case 'T18': {
      const grid = (item: ReturnType<typeof base>, rule: 'union' | 'intersection' | 'xor') => ({
        ...item, kind: 'spatial-grid', rule, gridSize: 3, first: [0, 4, 8], second: [4, 5, 8],
      })
      return compileMemorySpeedForm({ ...identifiers, practice: practice(taskId, 2).map(item => grid(item, 'intersection')),
        items: formal(taskId, 16).map((item, index) => grid(item, index < 8 ? 'intersection' : 'union')) })
    }
    case 'T19':
      return compileMemorySpeedForm({ ...identifiers, codingMapping: mapping,
        practice: practice(taskId, 2).map((item, index) => ({ ...item, kind: 'coding', cue: String(index + 3) })),
        items: formal(taskId, 120).map((item, index) => ({ ...item, kind: 'coding', cue: String(index % 6) })) })
    case 'T20': {
      const search = (item: ReturnType<typeof base>, index: number) => ({
        ...item, kind: 'search', targets: [item.itemId + '-c', item.itemId + '-not-present'],
        row: [item.itemId + '-a', item.itemId + '-b', item.itemId + (index % 2 === 0 ? '-c' : '-d'), item.itemId + '-e'],
      })
      return compileMemorySpeedForm({ ...identifiers, practice: practice(taskId, 6).map(search), items: formal(taskId, 100).map(search) })
    }
    case 'T21': {
      const cancellation = (item: ReturnType<typeof base>, index: number, count: number) => ({
        ...item, kind: 'cancellation', layout: index === 0 ? 'regular' : 'random', columns: 5,
        targets: [item.itemId + '-target'], cells: Array.from({ length: count }, (_, position) => item.itemId +
          ((index === 0 ? position : (position + 17) % count) < count * 0.4 ? '-target' : '-foil')),
      })
      return compileMemorySpeedForm({ ...identifiers, practice: practice(taskId, 2).map((item, index) => cancellation(item, index, 10)),
        items: formal(taskId, 2).map((item, index) => cancellation(item, index, 50)) })
    }
    case 'T22':
    case 'T23': {
      const size = taskId === 'T22' ? 30 : 50
      const naming = (item: ReturnType<typeof base>, index: number, count: number, prefix: string) => ({
        ...item, kind: 'naming', cells: Array.from({ length: count }, (_, position) => taskId === 'T22'
          ? { cueId: item.itemId + '-dots-' + position, quantity: (position + index) % 5 + 1 }
          : { cueId: prefix + '-glyph-' + ((position + index) % 5 + 1) }),
      })
      return compileMemorySpeedForm({ ...identifiers, practice: practice(taskId, 2).map((item, index) => naming(item, index, 20, 'practice')),
        items: formal(taskId, 2).map((item, index) => naming(item, index, size, 'formal')) })
    }
    case 'T24': {
      const pair = (item: ReturnType<typeof base>) => {
        const cue = item.itemId + '-cue'
        const meaningId = item.itemId + '-meaning'
        const meaningAssetId = item.itemId + '-asset'
        const choices = [0, 1, 2].map(index => ({
          meaningId: item.itemId + '-wrong-' + index, assetId: item.itemId + '-wrong-asset-' + index,
        })).concat({ meaningId, assetId: meaningAssetId })
        return { ...item, kind: 'association', cue, meaningId, meaningAssetId, recognitionChoices: choices,
          ...(mode === 'oral-meaning' ? {} : { recallChoices: choices }) }
      }
      return compileMemorySpeedForm({ ...identifiers, practice: practice(taskId, 2).map(pair), items: formal(taskId, 8).map(pair) })
    }
    default: throw new Error('Unexpected test configuration')
  }
}

const sequenceRow = (itemId: string, kind: string, values: unknown[]) => ({
  itemId, status: 'VALID', response: { kind, values }, presentedAtMs: 10, exposureCompletedAtMs: 15_000, responseAtMs: 15_010,
})
const speedRow = (itemId: string, response: unknown, index: number, from = 100, to = 101) => ({
  itemId, status: 'VALID', response, presentedAtMs: from + index * 100, responseAtMs: to + index * 100,
})
const timing = (form: MemorySpeedForm, blockId = 'form', duration = form.protocol.timing.fixedDurationMs!, disposition = 'duration') => ({
  formHash: form.formHash, windows: [{ blockId, openedAtMs: 100, closedAtMs: 100 + duration, disposition }],
})

const tasks = [
  ['T12', 'auditory-keyboard'], ['T13', 'auditory-keyboard'], ['T14', 'auditory-keyboard'],
  ['T15', 'auditory-keyboard'], ['T16', 'auditory-keyboard'], ['T17', 'symbol'], ['T18', 'spatial-grid'],
  ['T19', 'digit-to-symbol'], ['T20', 'keyboard-search'], ['T21', 'touch-cancellation'],
  ['T22', 'quantity-paper'], ['T23', 'hanzi-naming'], ['T24', 'word-choice'],
] as const

describe.each(tasks)('%s frozen %s protocol', (taskId, mode) => {
  const form = compile(taskId, mode)
  const association = taskId === 'T24' ? { attemptId: 'fixture-attempt', state: startAssociationPhases(form, 'fixture-attempt', 100) } : undefined
  const phase = association ? { phase: 'training-1' } : {}
  it('binds only frozen recognized identities', () => {
    expect(form.protocol).toMatchObject({ taskId, mode, referenceMode: 'none', protocolVersion: '1.0.0' })
    expect(form.formHash).toMatch(/^[a-f0-9]{64}$/)
    expect(Object.isFrozen(form.items[0])).toBe(true)
    expect(compile(taskId, mode).formHash).toBe(form.formHash)
  })
  it('forbids invalid task modes', () => {
    expect(() => createMemorySpeedProtocol(protocol(taskId, 'unrecognized'))).toThrow()
  })
  it('keeps practice and formal identifiers independent', () => {
    const practiceIds = new Set(form.practice.map(item => item.itemId))
    expect(form.items.filter(item => practiceIds.has(item.itemId))).toEqual([])
    expect(form.protocol.design.formalFeedback).toBe(false)
    expect(form.protocol.design.retrainLimit).toBe(1)
  })
  it('produces descriptive-only reports without imputing missing data', () => {
    const report = scoreMemorySpeed({ form, observations: [] })
    expect(report).toMatchObject({ scaled: null, referenceMode: 'none', quality: { statuses: { VALID: 0 } } })
    expect(report.quality.statuses.NOT_PRESENTED).toBe(form.items.length * (taskId === 'T24' ? 6 : 1))
  })
  it('refuses unknown trial identities', () => {
    expect(() => scoreMemorySpeed({ form, observations: [{ itemId: 'foreign', status: 'SKIPPED', reason: 'declined', ...phase }], association })).toThrow()
  })
  it('rejects duplicate rows', () => {
    const row = { itemId: form.items[0].itemId, status: 'SKIPPED', reason: 'declined', ...phase }
    expect(() => scoreMemorySpeed({ form, observations: [row, row], association })).toThrow()
  })
  it('refuses forged response kinds', () => {
    expect(() => scoreMemorySpeed({ form, observations: [{ itemId: form.items[0].itemId, status: 'VALID',
      response: { kind: 'unknown', answer: 1 }, ...phase }], association })).toThrow()
  })
  it('rejects client-computed score or unsolicited payloads', () => {
    expect(() => scoreMemorySpeed({ form, observations: [{ itemId: form.items[0].itemId, status: 'SKIPPED',
      reason: 'declined', scaled: 123, ...phase }], association })).toThrow()
  })
  it('rejects a response preceding presentation', () => {
    expect(() => scoreMemorySpeed({ form, observations: [{ itemId: form.items[0].itemId, status: 'SKIPPED',
      reason: 'declined', presentedAtMs: 100, responseAtMs: 99, ...phase }], association })).toThrow()
  })
  it('rejects claiming that a shown item was unpresented', () => {
    expect(() => scoreMemorySpeed({ form, observations: [{ itemId: form.items[0].itemId, status: 'NOT_PRESENTED',
      reason: 'end', presentedAtMs: 100, ...phase }], association })).toThrow()
  })
  it.each(memorySpeedStatuses.filter(status => status !== 'VALID'))('retains %s as a separate missing state', status => {
    const report = scoreMemorySpeed({ form, observations: [
      { itemId: form.items[0].itemId, status, reason: 'fixture-reason', ...phase },
    ], association })
    expect(report.quality.statuses[status]).toBe(status === 'NOT_PRESENTED' ? form.items.length * (taskId === 'T24' ? 6 : 1) : 1)
    expect(report.quality.statuses.VALID).toBe(0)
  })
  it('blocks unauthorized physical timing review', () => {
    expect(() => assertMemorySpeedEvidence(form, [])).toThrow()
  })
  it('rejects a different device during preflight', () => {
    expect(() => assertMemorySpeedPreflight(form.protocol, { deviceProfile: 'foreign', assetsPreloaded: true })).toThrow()
  })
  it('rejects projecting an unassigned form', () => {
    expect(() => projectMemorySpeedStep({ form, delivery: { formHash: 'f'.repeat(64),
      lane: 'formal', itemIndex: 0, part: { kind: 'respond' } }, association })).toThrow()
  })
  it('rejects projecting another item outside the frozen form', () => {
    expect(() => projectMemorySpeedStep({ form, delivery: { formHash: form.formHash,
      lane: 'formal', itemIndex: form.items.length, part: { kind: 'respond' } }, association })).toThrow()
  })
  it('does not send answers, review evidence or full stimulus sequences to the respondent', () => {
    const publicStep = projectMemorySpeedStep({ form, delivery: { formHash: form.formHash,
      lane: 'formal', itemIndex: 0, part: { kind: 'respond' } }, association })
    expect(publicStep).not.toHaveProperty('sequence')
    expect(publicStep).not.toHaveProperty('stimulusHash')
    expect(publicStep).not.toHaveProperty('meaningId')
    expect(publicStep).not.toHaveProperty('blindReviewEvidenceHashes')
  })
})

describe('memory and spatial golden scores', () => {
  it.each(['T12', 'T13', 'T14', 'T16'] as const)('%s recomputes exact and positional digit scores', taskId => {
    const form = compile(taskId, 'auditory-keyboard')
    const item = form.items[0]
    if (item.kind !== 'digit-sequence') throw new Error('fixture mismatch')
    const expected = taskId === 'T13' ? [...item.sequence].reverse() : taskId === 'T14' ? [...item.sequence].sort((a, b) => a - b)
      : taskId === 'T16' ? item.sequence.slice(-item.span!) : item.sequence
    const correct = scoreMemorySpeed({ form, observations: [sequenceRow(item.itemId, item.kind, expected)] })
    expect(correct.raw).toMatchObject({ completeCorrect: 1, positionCorrect: expected.length, maxSpan: expected.length, validTrials: 1 })
    const partial = scoreMemorySpeed({ form, observations: [sequenceRow(item.itemId, item.kind, expected.slice(0, -1))] })
    expect(partial.raw).toMatchObject({ completeCorrect: 0, positionCorrect: expected.length - 1, maxSpan: 0 })
    const early = { ...sequenceRow(item.itemId, item.kind, expected), exposureCompletedAtMs: 20 }
    expect(() => scoreMemorySpeed({ form, observations: [early] })).toThrow(/complete timed presentation/)
  })
  it('T13 distinguishes a forward response from backward recall', () => {
    const form = compile('T13', 'auditory-keyboard')
    const item = form.items[0]
    if (item.kind !== 'digit-sequence') throw new Error('fixture mismatch')
    expect(scoreMemorySpeed({ form, observations: [sequenceRow(item.itemId, item.kind, item.sequence)] }).raw)
      .toMatchObject({ completeCorrect: 0, forwardInsteadOfBackward: 1 })
  })
  it('T14 keeps duplicate digits and uses the full target as position denominator', () => {
    const form = compile('T14', 'auditory-keyboard')
    const item = form.items.find(item => item.kind === 'digit-sequence' && new Set(item.sequence).size < item.sequence.length)
    if (!item || item.kind !== 'digit-sequence') throw new Error('fixture mismatch')
    const expected = [...item.sequence].sort((a, b) => a - b)
    expect(scoreMemorySpeed({ form, observations: [sequenceRow(item.itemId, item.kind, expected)] }).raw)
      .toMatchObject({ completeCorrect: 1, totalPositions: expected.length })
  })
  it('T15 scores digits first, normalizes case, keeps the original alphabetic and numeric domains', () => {
    const form = compile('T15', 'auditory-keyboard')
    const item = form.items[0]
    if (item.kind !== 'letter-number-sequence') throw new Error('fixture mismatch')
    const digit = item.sequence.find(value => typeof value === 'number')!
    const letter = item.sequence.find(value => typeof value === 'string')!
    expect(scoreMemorySpeed({ form, observations: [sequenceRow(item.itemId, item.kind, [digit, letter.toLowerCase()])] }).raw)
      .toMatchObject({ completeCorrect: 1, groupingErrors: 0, sortingErrors: 0 })
    expect(scoreMemorySpeed({ form, observations: [sequenceRow(item.itemId, item.kind, [letter, digit])] }).raw)
      .toMatchObject({ completeCorrect: 0, groupingErrors: 1 })
  })
  it('T16 serves only a single audio clip and no future length or stimulus', () => {
    const form = compile('T16', 'auditory-keyboard')
    const step = projectMemorySpeedStep({ form, delivery: { formHash: form.formHash,
      lane: 'formal', itemIndex: 0, part: { kind: 'present', index: 0 } } })
    expect(step).toMatchObject({ stage: 'present', durationMs: 550 })
    expect(step).not.toHaveProperty('length')
    expect(step).not.toHaveProperty('sequence')
  })
  it('T17 differentiates identity, serial accuracy and distractor intrusions', () => {
    const form = compile('T17', 'symbol')
    const item = form.items[2]
    if (item.kind !== 'visual-sequence') throw new Error('fixture mismatch')
    const [first, second, third] = item.sequence
    const response = sequenceRow(item.itemId, item.kind, [second, first, third])
    expect(scoreMemorySpeed({ form, observations: [response] }).raw)
      .toMatchObject({ completeCorrect: 0, positionCorrect: 1, identityCorrect: 3, intrusions: 0 })
    const foil = sequenceRow(item.itemId, item.kind, [first, second, item.responsePool[0]])
    expect(scoreMemorySpeed({ form, observations: [foil] }).raw)
      .toMatchObject({ completeCorrect: 0, positionCorrect: 2, identityCorrect: 2, intrusions: 1 })
    expect(() => scoreMemorySpeed({ form, observations: [sequenceRow(item.itemId, item.kind, [first, first])] })).toThrow()
  })
  it('T18 scores set selection independent of response order', () => {
    const form = compile('T18', 'spatial-grid')
    const itemId = form.items[0].itemId
    const row = { itemId, status: 'VALID', response: { kind: 'spatial-grid', positions: [8, 4] },
      presentedAtMs: 0, exposureCompletedAtMs: 3500, responseAtMs: 4200 }
    expect(scoreMemorySpeed({ form, observations: [row] }).raw).toMatchObject({ completeCorrect: 1, validTrials: 1 })
    const result = scoreMemorySpeed({ form, observations: [{ ...row, response: { ...row.response, positions: [4, 5] } }] })
    expect(result.raw.kind === 'spatial' && result.raw.byRule[0]).toMatchObject({ completeCorrect: 0, hits: 1, targets: 2, falseAlarms: 1 })
  })
})

describe('fixed and examiner-timed golden scores', () => {
  it('T19 scores 45/48 in 90 seconds and does not penalize 72 unreached prompts', () => {
    const form = compile('T19', 'digit-to-symbol')
    const rows = form.items.slice(0, 48).map((item, index) => speedRow(item.itemId, {
      kind: 'coding', answer: 'symbol-' + ((index + Number(index >= 45)) % 6),
    }, index))
    const score = scoreMemorySpeed({ form, observations: rows, timing: timing(form) })
    expect(score.raw).toMatchObject({ correctCount: 45, wrongCount: 3, accuracy: .9375, correctPerMinute: 30, unreached: 72 })
    expect(scoreMemorySpeed({ form, observations: rows, timing: timing(form, 'form', 15_000, 'interrupted') }).raw)
      .toMatchObject({ correctCount: null, correctPerMinute: null, descriptiveCorrect: 45 })
    expect(() => scoreMemorySpeed({ form, observations: [speedRow(form.items[0].itemId, { kind: 'coding', answer: 'symbol-0' },
      0, 100, 90_100)], timing: timing(form) })).toThrow(/deadline/)
  })
  it('T20 reports hits and false alarms, rejects gaps, and does not penalize skipped rows', () => {
    const form = compile('T20', 'keyboard-search')
    const rows = [
      speedRow(form.items[0].itemId, { kind: 'search', present: true }, 0),
      speedRow(form.items[1].itemId, { kind: 'search', present: true }, 1),
      { itemId: form.items[2].itemId, status: 'SKIPPED', reason: 'declined', presentedAtMs: 300 },
    ]
    const score = scoreMemorySpeed({ form, observations: rows, timing: timing(form) })
    expect(score.raw).toMatchObject({ correctCount: 1, accuracy: .5, hits: 1, falseAlarms: 1, skipped: 1, unreached: 97 })
    expect(() => scoreMemorySpeed({ form, observations: rows.slice(1), timing: timing(form) })).toThrow(/prefix/)
  })
  it('T21 scores each selected position only once and suppresses interrupted speed', () => {
    const form = compile('T21', 'touch-cancellation')
    const positions = [...Array.from({ length: 15 }, (_, index) => index), 21, 22, 23, 23]
    const observations = [speedRow(form.items[0].itemId, { kind: 'cancellation', selected: positions }, 0, 100, 60_100)]
    const report = scoreMemorySpeed({ form, observations, timing: timing(form, form.items[0].itemId) })
    expect(report.raw.kind === 'cancellation' && report.raw.blocks[0]).toMatchObject({ hitRate: .75, falseAlarmRate: .1, hitsPerMinute: 15 })
    const interrupted = scoreMemorySpeed({ form, observations,
      timing: timing(form, form.items[0].itemId, 60_000, 'interrupted') })
    expect(interrupted.raw.kind === 'cancellation' && interrupted.raw.blocks[0]).toMatchObject({ hits: 15, hitsPerMinute: null })
  })
  it.each([
    ['T22', 'quantity-paper', 30, 27, 20_000, 1.35], ['T23', 'hanzi-naming', 50, 45, 25_000, 1.8],
  ] as const)('%s computes observed naming rates without treating timeouts as complete', (taskId, mode, total, correct, ms, expected) => {
    const form = compile(taskId, mode)
    const itemId = form.items[0].itemId
    const observations = [speedRow(itemId, { kind: 'naming', marks: Array.from({ length: total }, (_, index) =>
      index < correct - 1 ? 'correct' : index === correct - 1 ? 'corrected' : 'error') }, 0, 100, 100 + ms)]
    const report = scoreMemorySpeed({ form, observations, timing: timing(form, itemId, ms, 'complete') })
    expect(report.raw.kind === 'naming' && report.raw.blocks[0]).toMatchObject({ correctPerSecond: expected, complete: true, selfCorrected: 1 })
    const timedOut = scoreMemorySpeed({ form, observations, timing: timing(form, itemId, ms, 'duration') })
    expect(timedOut.raw.kind === 'naming' && timedOut.raw.blocks[0]).toMatchObject({ correctPerSecond: null, complete: false })
  })
})

function finishAssociation(form: MemorySpeedForm, delayMs: number) {
  const attemptId = 'fixture-association'
  let state = startAssociationPhases(form, attemptId, 100)
  for (const expectedPhase of activeAssociationPhases) {
    const serverNowMs = state.phaseStartedAtMs + (expectedPhase === 'delay-wait' ? delayMs : 25_000)
    state = advanceAssociationPhase({ form, attemptId, state, expectedPhase, serverNowMs })
  }
  return { attemptId, state }
}

describe('T24 association phases', () => {
  it('recovers server checkpoints and reports a valid delay difference', () => {
    const form = compile('T24', 'word-choice')
    const association = finishAssociation(form, 25 * 60_000)
    const phaseScores = { 'training-1': 2, 'training-3': 5, immediate: 6, delayed: 4, recognition: 7 } as const
    const observations = Object.entries(phaseScores).flatMap(([phase, correct]) => form.items.map((item, index) => {
      if (item.kind !== 'association') throw new Error('fixture mismatch')
      const start = association.state.enteredPhaseTimesMs[activeAssociationPhases.findIndex(active => active === phase)]
      return { itemId: item.itemId, phase, status: 'VALID', presentedAtMs: start + 100, responseAtMs: start + 200,
        response: { kind: 'association', responseId: index < correct ? item.meaningId : item.recognitionChoices[0].meaningId } }
    }))
    const replayed = JSON.parse(JSON.stringify(association))
    const report = scoreMemorySpeed({ form, observations, association: replayed })
    expect(report.raw).toMatchObject({ immediate: { rate: .75 }, delayed: { rate: .5 },
      recognition: { rate: .875 }, retentionDifference: -.25, learningGain: .375 })
  })
  it('retains immediate data for a late delay and rejects a premature transition', () => {
    const form = compile('T24', 'word-choice')
    const start = startAssociationPhases(form, 'fixture-association', 100)
    expect(() => advanceAssociationPhase({ form, attemptId: start.attemptId, state: start,
      expectedPhase: 'training-1', serverNowMs: 101 })).toThrow(/frozen exposure schedule/)
    const association = finishAssociation(form, 31 * 60_000)
    const item = form.items[0]
    if (item.kind !== 'association') throw new Error('fixture mismatch')
    const startAt = association.state.enteredPhaseTimesMs[3]
    const report = scoreMemorySpeed({ form, association, observations: [{
      itemId: item.itemId, phase: 'immediate', status: 'VALID', presentedAtMs: startAt,
      responseAtMs: startAt + 10, response: { kind: 'association', responseId: item.meaningId },
    }] })
    expect(report.raw).toMatchObject({ immediate: { correct: 1 },
      delayed: { status: 'INVALID_PROTOCOL', rate: null }, retentionDifference: null })
  })
})

describe('controlled memory and speed administration', () => {
  it('requires each exposure to complete before the item may be answered', () => {
    const form = compile('T12', 'auditory-keyboard')
    const started = advanceControlledMemorySpeedState(form, undefined, { type: 'start' }, 100)
    const firstItem = form.practice[0]
    if (firstItem.kind !== 'digit-sequence') throw new Error('fixture mismatch')
    const shown = advanceControlledMemorySpeedState(form, started.state, { type: 'present' }, 100)
    expect(shown.view.step).toMatchObject({ stage: 'present', media: 'audio' })
    const earlyAnswer = { type: 'commit' as const, command: { type: 'response' as const, itemId: firstItem.itemId,
      response: { kind: 'digit-sequence' as const, values: firstItem.sequence } } }
    expect(() => advanceControlledMemorySpeedState(form, shown.state, earlyAnswer, 200)).toThrow()
    const exposed = { type: 'commit' as const, command: { type: 'exposed' as const, itemId: firstItem.itemId, observedMs: 550 } }
    const firstDone = advanceControlledMemorySpeedState(form, shown.state, exposed, 650)
    expect(firstDone.view).toMatchObject({ readyInMs: 450, step: { stage: 'wait' } })
    expect(() => advanceControlledMemorySpeedState(form, firstDone.state, { type: 'present' }, 1_050)).toThrow()
    const late = advanceControlledMemorySpeedState(form, firstDone.state, { type: 'present' }, 1_601)
    expect(late.view.practiceFeedback).toBe('incorrect')
    const next = advanceControlledMemorySpeedState(form, firstDone.state, { type: 'present' }, 1_350)
    expect(next.view.step).toMatchObject({ stage: 'present', media: 'audio' })
    const nextDone = advanceControlledMemorySpeedState(form, next.state, exposed, 1_900)
    const respond = advanceControlledMemorySpeedState(form, nextDone.state, { type: 'present' }, 1_900)
    expect(respond.view.step).toMatchObject({ stage: 'respond', responseLimit: 2 })
    expect(advanceControlledMemorySpeedState(form, respond.state, earlyAnswer, 1_950).view.practiceFeedback).toBe('correct')
  })

  it('does not replay an already-exposed audio stimulus after a refresh', () => {
    const form = compile('T13', 'auditory-keyboard')
    const started = advanceControlledMemorySpeedState(form, undefined, { type: 'start' }, 100)
    const shown = advanceControlledMemorySpeedState(form, started.state, { type: 'present' }, 100)
    const resumed = advanceControlledMemorySpeedState(form, shown.state, { type: 'refresh' }, 110)
    expect(resumed.view.step).toMatchObject({ stage: 'wait', itemId: form.practice[1].itemId })
    expect(resumed.view.practiceFeedback).toBe('incorrect')
  })

  it('accepts only a pre-deadline cancellation selection and locks the known snapshot', () => {
    const form = compile('T21', 'touch-cancellation')
    const initial = advanceControlledMemorySpeedState(form, undefined, { type: 'start' }, 0)
    const show = (state: typeof initial.state, ms: number) => advanceControlledMemorySpeedState(form, state, { type: 'present' }, ms).state
    const answer = (state: typeof initial.state, itemId: string, selected: number[], now: number) => advanceControlledMemorySpeedState(form,
      state, { type: 'commit', command: { type: 'response', itemId, response: { kind: 'cancellation', selected } } }, now).state
    const formalState = form.practice.reduce((state, item, index) => {
      if (item.kind !== 'cancellation') throw new Error('fixture mismatch')
      const expected = item.cells.flatMap((symbol, index) => item.targets.includes(symbol) ? [index] : [])
      return answer(show(state, index * 10), item.itemId, expected, index * 10 + 5)
    }, initial.state)
    const presenting = show(formalState, 30)
    const itemId = form.items[0].itemId
    const pending = answer(presenting, itemId, [0, 1, 1], 60_000)
    expect(() => answer(pending, itemId, [0, 1, 2], 60_031)).toThrow()
    expect(controlledMemorySpeedCommandSchema.safeParse({
      type: 'commit', command: { type: 'deadline', itemId, selection: [0, 1, 2] },
    }).success).toBe(false)
    const resumed = advanceControlledMemorySpeedState(form, pending, { type: 'refresh' }, 60_010)
    expect(resumed.view.savedSelection).toEqual([0, 1, 1])
    for (const action of [
      { type: 'commit', command: { type: 'deadline', itemId } },
      { type: 'refresh' },
      { type: 'commit', command: { type: 'interrupted', itemId, reason: 'focus' } },
    ] satisfies ControlledMemorySpeedCommand[]) {
      const expired = advanceControlledMemorySpeedState(form, pending, action, 60_031)
      expect(expired.state.windows[0]).toMatchObject({ closedAtMs: 60_030, disposition: 'duration' })
      expect(expired.state.observations[0]).toMatchObject({
        itemId, status: 'VALID', response: { kind: 'cancellation', selected: [0, 1, 1] },
      })
    }
  })
});

it('T24 resumes the same delay window from the existing authenticated encrypted checkpoint format', () => {
  const form = compile('T24', 'word-choice')
  const attemptId = 'fixture-resume'
  const bindingHash = 'a'.repeat(64)
  const started = advanceControlledAssociationState({ form, attemptId, action: { type: 'start' }, now: 10 })
  const waiting = (['training-1', 'training-2', 'training-3', 'immediate'] as const).reduce((prior, expectedPhase) => {
    return advanceControlledAssociationState({ form, attemptId, prior, now: prior.lastAt + 25_000,
      action: { type: 'commit', command: { expectedPhase, disposition: 'submitted', observations: [] } } }).state
  }, started.state)
  expect(waiting.schedule.phase).toBe('delay-wait')
  vi.stubEnv('DATA_ENCRYPTION_KEY', '1'.repeat(64))
  try {
    const cipher = encryptCompactField({ kind: 'COGNITIVE_ABILITY_ASSOCIATION_V1', bindingHash, state: waiting })
    const resume = () => controlledAssociationTranscriptSchema.parse(decryptCompactField<unknown>(cipher)).state
    const halfWait = waiting.lastAt + 10 * 60_000
    const resumed = advanceControlledAssociationState({ form, attemptId, prior: resume(), now: halfWait,
      action: { type: 'refresh' } })
    expect(resumed.view).toEqual({ phase: 'delay-wait', readyInMs: 10 * 60_000, delayStatus: null })
    const startDelay = { type: 'commit' as const, command: { expectedPhase: 'delay-wait' as const,
      disposition: 'submitted' as const, observations: [] } }
    expect(() => advanceControlledAssociationState({ form, attemptId, prior: resume(), now: halfWait, action: startDelay })).toThrow()
    expect(() => advanceControlledAssociationState({ form, attemptId: 'other-attempt', prior: resume(),
      now: waiting.lastAt + 25 * 60_000, action: startDelay })).toThrow()
    const delayed = advanceControlledAssociationState({ form, attemptId, prior: resume(),
      now: waiting.lastAt + 25 * 60_000, action: startDelay })
    expect(delayed.view).toMatchObject({ phase: 'delayed', delayStatus: 'VALID' })
    expect(delayed.state.schedule.immediateCompletedAtMs).toBe(waiting.lastAt)
  } finally {
    vi.unstubAllEnvs()
  }
});

describe('participant-controlled T24 association transport', () => {
  it.each([
    [25, 'VALID', 4],
    [31, 'INVALID_PROTOCOL', null],
  ] as const)('reopens the same attempt after %d minutes and scores only eligible delay', (delayMinutes, delayStatus, delayedCorrect) => {
    const form = compile('T24', 'word-choice')
    const attemptId = 'fixture-participant-t24'
    let now = 100
    let next = advanceNativeAssociationDelivery({ form, attemptId, action: { type: 'start' }, now })
    let earlyReopenChecked = false
    function send(action: ControlledMemorySpeedCommand, time: number) {
      next = advanceNativeAssociationDelivery({ form, attemptId, previous: next.state, action, now: time })
      now = time
    }
    for (let turn = 0; next.state.phase !== 'finished' && turn < 300; turn++) {
      const { view, state } = next
      const step = view.step
      if (view.delayedWait && !earlyReopenChecked) {
        expect(JSON.stringify(step)).not.toMatch(/sampleAsset|meaningId|responseId/)
        expect(state.association.schedule.immediateCompletedAtMs).toBe(now)
        expect(view.readyInMs).toBe(20 * 60_000)
        const begin: ControlledMemorySpeedCommand = { type: 'commit', command: { type: 'begin-delayed', itemId: step!.itemId } }
        expect(() => advanceNativeAssociationDelivery({ form, attemptId, previous: state,
          action: begin, now: now + 19 * 60_000 })).toThrow()
        expect(() => advanceNativeAssociationDelivery({ form, attemptId, previous: state,
          action: { type: 'present' }, now: now + 25 * 60_000 })).toThrow()
        next = advanceNativeAssociationDelivery({ form, attemptId,
          previous: JSON.parse(JSON.stringify(state)), action: { type: 'refresh' }, now: now + 10 * 60_000 })
        expect(next.view.readyInMs).toBe(10 * 60_000)
        send(begin, now + delayMinutes * 60_000)
        earlyReopenChecked = true
        continue
      }
      if (!step || step.stage === 'wait') send({ type: 'present' }, now + (view.readyInMs ?? 0))
      else if (step.stage === 'present') send({
        type: 'commit', command: { type: 'exposed', itemId: step.itemId, observedMs: 2000 },
      }, now + 2000)
      else {
        const item = [...form.practice, ...form.items].find(item => item.itemId === step.itemId)
        if (!item || item.kind !== 'association') throw new Error('fixture mismatch')
        const correct = view.associationPhase === 'immediate' ? 6 : view.associationPhase === 'delayed' ? 4
          : view.associationPhase === 'recognition' ? 7 : 8
        const answer = state.position < correct ? item.meaningId : item.recognitionChoices[0].meaningId
        send({ type: 'commit', command: { type: 'response', itemId: step.itemId,
          response: { kind: 'association', responseId: answer } } }, now + 1)
      }
    }
    expect(earlyReopenChecked).toBe(true)
    expect(next.state.phase).toBe('finished')
    const association = next.state.association
    const report = scoreMemorySpeed({ form, observations: association.observations, association: { attemptId, state: association.schedule } })
    expect(report.raw).toMatchObject({
      immediate: { correct: 6, validTrials: 8 }, delayed: { status: delayStatus, correct: delayedCorrect },
      recognition: { correct: 7, validTrials: 8 }, actualDelayMs: delayMinutes * 60_000,
    })
  })
})

it('projects only the frozen span or spatial rule for instructions before current exposure', () => {
  const running = compile('T16', 'auditory-keyboard')
  const digits = projectMemorySpeedStep({ form: running,
    delivery: { formHash: running.formHash, lane: 'formal', itemIndex: 0, part: { kind: 'wait' } } })
  expect(digits).toMatchObject({ stage: 'wait', span: 3 })
  expect(digits).not.toHaveProperty('assetId')
  expect(digits).not.toHaveProperty('sequence')
  const spatial = compile('T18', 'spatial-grid')
  const grid = projectMemorySpeedStep({ form: spatial,
    delivery: { formHash: spatial.formHash, lane: 'formal', itemIndex: 8, part: { kind: 'wait' } } })
  expect(grid).toMatchObject({ stage: 'wait', rule: 'union' })
  expect(grid).not.toHaveProperty('targets')
  expect(grid).not.toHaveProperty('distractors')
})

it('keeps the T17 gap and mask after delayed server receipts without revealing the next stimulus', () => {
  const form = compile('T17', 'symbol')
  const itemId = form.practice[0].itemId
  const first = advanceControlledMemorySpeedState(form, undefined, { type: 'start' }, 100)
  const shown = advanceControlledMemorySpeedState(form, first.state, { type: 'present' }, 100)
  expect(shown.view.step).toMatchObject({ stage: 'present', maskAfterExposure: false })
  const expose = { type: 'commit', command: { type: 'exposed', itemId, observedMs: 750 } } as const
  const pause = advanceControlledMemorySpeedState(form, shown.state, expose, 1150)
  expect(pause.view).toMatchObject({ readyInMs: 250, step: { stage: 'wait', visualPause: 'blank' } })
  expect(pause.view.step).not.toHaveProperty('assetId')
  const finalImage = advanceControlledMemorySpeedState(form, pause.state, { type: 'present' }, 1400)
  expect(finalImage.view.step).toMatchObject({ stage: 'present', maskAfterExposure: true })
  const masked = advanceControlledMemorySpeedState(form, finalImage.state, expose, 2500)
  expect(masked.view).toMatchObject({ readyInMs: 500, step: { stage: 'wait', visualPause: 'mask' } })
  expect(masked.view.step).not.toHaveProperty('responsePool')
  expect(() => advanceControlledMemorySpeedState(form, masked.state, { type: 'present' }, 2999)).toThrow()
  expect(advanceControlledMemorySpeedState(form, masked.state, { type: 'present' }, 3000).view.step)
    .toMatchObject({ stage: 'respond' })
})
