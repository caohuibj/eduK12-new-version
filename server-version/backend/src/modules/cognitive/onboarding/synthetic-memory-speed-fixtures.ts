import { createHash } from 'node:crypto'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { advanceAssociationPhase, activeAssociationPhases, startAssociationPhases } from '../../cognitive-ability/memory-speed/administration'
import { compileChildAuditoryDigitForm } from '../../cognitive-ability/memory-speed/compound'
import { generateAuditoryMemoryCandidates } from '../../cognitive-ability/memory-speed/auditory-candidates'
import {
  compileMemorySpeedForm, expectedSearchAnswer, expectedSpatialPositions,
  type CompileMemorySpeedFormInput, type MemorySpeedForm, type MemorySpeedMaterial,
} from '../../cognitive-ability/memory-speed/materials'
import type { ControlledMemorySpeedTask } from '../../cognitive-ability/memory-speed/native-material'
import type { MemorySpeedObservationInput, MemorySpeedResponse, MemorySpeedTimingWindow } from '../../cognitive-ability/memory-speed/observations'
import type { MemorySpeedProtocolInput } from '../../cognitive-ability/memory-speed/protocol'
import { syntheticVisualMemorySpeedMaterial } from './synthetic-memory-speed-visual-material'

const bindingHash = 'd'.repeat(64)
const formReport = { reportVersion: '1.0.0' as const, referenceMode: 'none' as const }
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const randomSeed = 'synthetic-cognitive-ability-onboarding-v1'

type AuditoryTask = 'T12' | 'T13' | 'T14' | 'T15' | 'T16'
type RawMetrics = Record<string, number | null>
type ExpectedMetrics = RawMetrics & { validItems: number; plannedItems: number; pendingItems: number }
const isAuditory = (task: ControlledMemorySpeedTask): task is AuditoryTask =>
  task === 'T12' || task === 'T13' || task === 'T14' || task === 'T15' || task === 'T16'

function silentClip(index: number) {
  const pcmBytes = 13_200 * 2
  const result = Buffer.alloc(44 + pcmBytes)
  result.write('RIFF', 0)
  result.writeUInt32LE(result.byteLength - 8, 4)
  result.write('WAVEfmt ', 8)
  result.writeUInt32LE(16, 16)
  result.writeUInt16LE(1, 20)
  result.writeUInt16LE(1, 22)
  result.writeUInt32LE(24000, 24)
  result.writeUInt32LE(48000, 28)
  result.writeUInt16LE(2, 32)
  result.writeUInt16LE(16, 34)
  result.write('data', 36)
  result.writeUInt32LE(pcmBytes, 40)
  result.writeUInt16LE(index, 44)
  return result
}

function auditoryMaterials(task: 'T12-T13' | AuditoryTask) {
  const tokens = [...Array.from({ length: 10 }, (_, index) => index), ...(task === 'T15' ? [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'] : [])]
  const assets = tokens.map((token, index) => {
    const bytes = silentClip(index)
    return { id: 'synthetic-memory-token-' + token, kind: 'audio' as const, mimeType: 'audio/wav',
      contents: bytes.toString('base64'), sha256: hash(bytes) }
  })
  const audioManifest = {
    locale: 'cmn-Hans-CN', version: 'synthetic-onboarding-v1', sampleRateHz: 24_000, normalizedLoudnessLufs: -18,
    assets: assets.map((asset, index) => ({ token: tokens[index], assetId: asset.id, durationMs: 550, sha256: asset.sha256 })),
    // Structural placeholders in a synthetic archive. No approved signer or review envelope exists.
    blindReviewEvidenceHashes: ['a'.repeat(64), 'b'.repeat(64)],
  }
  const build = (taskId: AuditoryTask, seed: string) => {
    const protocol: MemorySpeedProtocolInput = { taskId, ageBand: 'A2', mode: 'auditory-keyboard', protocolVersion: '1.0.0',
      scoringVersion: '1.0.0', deviceProfile: 'synthetic-onboarding' }
    return { ...generateAuditoryMemoryCandidates({ protocol, candidatePrefix: 'synthetic-' + taskId, seed }),
      bankVersion: 'synthetic-auditory-bank', formVersion: 'synthetic-auditory-form', protocol, audioManifest }
  }
  if (task !== 'T12-T13') return { formInputs: [build(task, randomSeed)], assets }
  const forward = build('T12', randomSeed)
  const hashes = new Set([...forward.items, ...forward.practice].map(item => item.stimulusHash))
  for (let index = 0; index < 25; index++) {
    const backward = build('T13', randomSeed + '-' + index)
    if ([...backward.items, ...backward.practice].every(item => !hashes.has(item.stimulusHash))) {
      return { formInputs: [forward, backward], assets }
    }
  }
  throw new Error('No deterministic independent synthetic forward/backward form pair')
}

function trialResponse(item: MemorySpeedMaterial, form: MemorySpeedForm, correct: boolean): MemorySpeedResponse {
  const { taskId } = form.protocol
  switch (item.kind) {
    case 'digit-sequence': {
      const values = taskId === 'T13' ? [...item.sequence].reverse() : taskId === 'T14' ? [...item.sequence].sort((a, b) => a - b)
        : taskId === 'T16' ? item.sequence.slice(-item.span!) : item.sequence
      return { kind: item.kind, values: correct ? values : [] }
    }
    case 'letter-number-sequence': {
      const numeric = item.sequence.filter(value => typeof value === 'number').sort((a, b) => a - b)
      const alphabetic = item.sequence.filter(value => typeof value === 'string').sort()
      return { kind: item.kind, values: correct ? [...numeric, ...alphabetic] : [] }
    }
    case 'visual-sequence': return { kind: item.kind, values: correct ? item.sequence : [] }
    case 'spatial-grid': return { kind: item.kind, positions: correct ? expectedSpatialPositions(item) : [] }
    case 'coding': {
      const mapping = form.codingMapping!.find(pair => (String(pair.digit) === item.cue) === correct)!
      return { kind: item.kind, answer: mapping.symbol, correctionCount: 0 }
    }
    case 'search': return { kind: item.kind, present: correct === expectedSearchAnswer(item) }
    case 'cancellation': return { kind: item.kind,
      selected: item.cells.flatMap((cell, index) => item.targets.includes(cell) ? [index] : []).slice(1) }
    case 'naming': return { kind: item.kind, marks: item.cells.map((_cell, index) => (index >= 3 ? 'correct' : 'error')) }
    case 'association': return { kind: item.kind,
      responseId: correct ? item.meaningId : item.recognitionChoices.find(choice => choice.meaningId !== item.meaningId)!.meaningId }
  }
}

const timingResponse = (item: MemorySpeedMaterial, form: MemorySpeedForm, start: number, correct: boolean, exposureMs = 0): MemorySpeedObservationInput => ({
  itemId: item.itemId, status: 'VALID', presentedAtMs: start,
  responseAtMs: start + exposureMs + 1,
  ...(exposureMs > 0 ? { exposureCompletedAtMs: start + exposureMs } : {}),
  response: trialResponse(item, form, correct),
})
const technical = (item: MemorySpeedMaterial, presentedAtMs: number): MemorySpeedObservationInput => ({
  itemId: item.itemId, status: 'INVALID_TECH', reason: 'synthetic-interruption', presentedAtMs,
})
const length = (item: MemorySpeedMaterial) => item.kind === 'digit-sequence' && item.span !== undefined ? item.span
  : 'sequence' in item ? item.sequence.length : 0

function simpleCase(form: MemorySpeedForm, complete: boolean, startsAt = 0) {
  const { taskId } = form.protocol
  const plannedItems = form.items.length
  const selected = complete ? form.items : form.items.slice(0, 1)
  let observations: MemorySpeedObservationInput[]
  let windows: MemorySpeedTimingWindow[] = []
  let timingInvalid = false
  let metrics: RawMetrics
  if (taskId === 'T19' || taskId === 'T20') {
    const elapsedMs = form.protocol.timing.fixedDurationMs!
    observations = selected.map((item, index) => timingResponse(item, form, startsAt + index * 30, !complete || index + 1 < plannedItems))
    const correct = complete ? plannedItems - 1 : 1
    timingInvalid = !complete
    windows = [{ blockId: 'form', openedAtMs: startsAt, closedAtMs: startsAt + (complete ? elapsedMs : 1000),
      disposition: complete ? 'duration' : 'interrupted' }]
    if (!complete) observations.push(technical(form.items[1], startsAt + 500))
    metrics = { numerator: complete ? correct : null, denominator: complete ? plannedItems : null,
      correctPerMinute: complete ? correct * 60_000 / elapsedMs : null, accuracy: correct / selected.length }
  } else if (taskId === 'T21' || taskId === 'T22' || taskId === 'T23') {
    const isCancellation = taskId === 'T21'
    const duration = isCancellation ? 60_000 : taskId === 'T22' ? 20_000 : 25_000
    const selected = form.items.slice(0, complete ? form.items.length : 1)
    timingInvalid = !complete
    windows = selected.map((item, index) => ({
      blockId: item.itemId, openedAtMs: startsAt + index * duration, closedAtMs: startsAt + (index + 1) * duration,
      disposition: complete || index === 0 && isCancellation ? isCancellation ? 'duration' : 'complete' : 'interrupted',
    }))
    observations = selected.map((item, index) => timingResponse(item, form, windows[index].openedAtMs, true))
    if (!complete) observations.push(technical(form.items[1], startsAt + duration + 1))
    if (isCancellation) {
      const available = selected.filter(item => item.kind === 'cancellation')
      const expected = (layout: 'regular' | 'random') => {
        const item = available.find(item => item.layout === layout)
        return item ? item.cells.filter(cell => item.targets.includes(cell)).length : null
      }
      const regularTargets = expected('regular')
      const randomTargets = expected('random')
      metrics = { regularHits: regularTargets === null ? null : regularTargets - 1, regularTargets,
        randomHits: randomTargets === null ? null : randomTargets - 1, randomTargets }
    } else {
      const named = (index: number) => {
        const item = selected[index]
        return complete && item?.kind === 'naming' ? (item.cells.length - 3) * 1000 / duration : null
      }
      metrics = { firstNamingRate: named(0), secondNamingRate: named(1) }
    }
  } else {
    observations = selected.map((item, index) => timingResponse(item, form, startsAt + index * 20_000,
      !complete || index + 1 < plannedItems, 15_000))
    metrics = { numerator: complete ? plannedItems - 1 : 1, denominator: selected.length }
    if (taskId !== 'T18') {
      const totalPositions = selected.reduce((total, item) => total + length(item), 0)
      const correct = complete ? selected.slice(0, -1) : selected
      metrics = { ...metrics, totalPositions, positionCorrect: complete ? totalPositions - length(selected[selected.length - 1]) : totalPositions,
        maxSpan: Math.max(...correct.map(length)) }
    }
  }
  const lastAt = Math.max(startsAt, ...observations.map(observation => observation.responseAtMs ?? observation.presentedAtMs ?? 0),
    ...windows.map(window => window.closedAtMs))
  return {
    state: {
      phase: 'finished' as const, step: 'waiting' as const, startsAt, lastAt, itemIndex: selected.length, presentationIndex: 0,
      practiceRound: 0, practiceCorrect: 0, readyAt: lastAt, presentationIssuedAt: null, presentedAt: null,
      exposureCompletedAt: null, cancellationResponse: null, windowOpenedAt: null, observations, windows,
      endReason: complete ? 'COMPLETED' as const : 'WITHDRAWN' as const,
    },
    metrics: { ...metrics, validItems: selected.length, plannedItems, pendingItems: 0 } as ExpectedMetrics,
    timingInvalid,
  }
}

function associationCase(form: MemorySpeedForm, complete: boolean) {
  const attemptId = 'synthetic-onboarding-association'
  const startsAt = 0
  let schedule = startAssociationPhases(form, attemptId, startsAt)
  let now = startsAt
  const source = form.items
  const correct = { immediate: complete ? 6 : 1, delayed: 4, recognition: 7 }
  const observations: MemorySpeedObservationInput[] = []
  for (const phase of activeAssociationPhases) {
    const stop = !complete && phase === 'delay-wait'
    const selected = complete ? source : phase === 'immediate' ? source.slice(0, 1) : []
    if (phase !== 'delay-wait') {
      observations.push(...selected.map((item, index) => ({
        ...timingResponse(item, form, now + index * 30, !(phase in correct) || index < correct[phase as keyof typeof correct]), phase,
      })))
    }
    now += phase === 'delay-wait' ? stop ? 1000 : 25 * 60_000 : 25_000
    schedule = advanceAssociationPhase({ form, attemptId, expectedPhase: phase, state: schedule, serverNowMs: now,
      disposition: stop ? 'withdrawn' : 'submitted' })
    if (stop) break
  }
  return {
    state: { phase: 'finished' as const, startsAt, lastAt: now, endReason: complete ? 'COMPLETED' as const : 'WITHDRAWN' as const,
      schedule, observations },
    metrics: { numerator: correct.immediate, denominator: complete ? source.length : 1, validItems: complete ? source.length : 1,
      plannedItems: source.length, pendingItems: 0, delayedCorrect: complete ? correct.delayed : null,
      delayedValid: complete ? source.length : null, recognitionCorrect: complete ? correct.recognition : null, recognitionValid: complete ? source.length : null },
    timingInvalid: false,
  }
}

/** Called only by the dedicated onboarding CLI/tests. The archive has no publication authority. */
export function memorySpeedPayload(task: ControlledMemorySpeedTask) {
  let formInputs: CompileMemorySpeedFormInput[]
  let assets: unknown[]
  if (task === 'T12-T13' || isAuditory(task)) {
    const material = auditoryMaterials(task)
    formInputs = material.formInputs
    assets = material.assets
  } else {
    const material = syntheticVisualMemorySpeedMaterial(task)
    formInputs = [material.formInput]
    assets = material.assets
  }
  const forms = formInputs.map(compileMemorySpeedForm)
  const form = forms[0]
  const compound = task === 'T12-T13' ? compileChildAuditoryDigitForm(form, forms[1]) : null
  const bytes = Buffer.from(JSON.stringify({ schemaVersion: 1, deviceMode: 'DESKTOP', forms: formInputs, assets, signedReviews: [] }))
  const plannedCount = forms.reduce((total, form) => total + form.items.length, 0)
  const originalFormHash = compound?.formHash ?? form.formHash
  const config = { materialSha256: hash(bytes), formSha256: canonicalHash([task, originalFormHash]),
    originalFormHash, plannedCount, report: formReport }
  function build(complete: boolean) {
    if (compound) {
      const forward = simpleCase(compound.forward, complete)
      const backward = complete ? simpleCase(compound.backward, true, forward.state.lastAt) : null
      const recent = backward ?? forward
      return {
        payload: { kind: 'COGNITIVE_ABILITY_CHILD_DIGITS_V1', bindingHash, formHash: compound.formHash,
          state: { phase: 'finished', startsAt: forward.state.startsAt, lastAt: recent.state.lastAt, endReason: recent.state.endReason,
            sessionPart: complete ? 'backward' : 'forward', forward: forward.state, backward: backward?.state ?? null } },
        metrics: { forwardNumerator: forward.metrics.numerator, forwardDenominator: forward.metrics.denominator,
          forwardPlanned: compound.forward.items.length, backwardNumerator: backward?.metrics.numerator ?? null,
          backwardDenominator: backward?.metrics.denominator ?? null, backwardPlanned: compound.backward.items.length,
          validItems: forward.metrics.validItems + (backward?.metrics.validItems ?? 0), plannedItems: plannedCount, pendingItems: 0 },
        timingInvalid: false,
      }
    }
    if (task === 'T24') {
      const { state: association, metrics, timingInvalid } = associationCase(form, complete)
      return { metrics, timingInvalid, payload: {
        kind: 'COGNITIVE_ABILITY_ASSOCIATION_DELIVERY_V1', bindingHash, formHash: form.formHash,
        state: { phase: 'finished', startsAt: association.startsAt, lastAt: association.lastAt, endReason: association.endReason,
          lane: 'formal', step: 'waiting', practiceRound: 0, practiceCorrect: 0, position: 0, readyAt: association.lastAt,
          issuedAt: null, observations: [], association },
      } }
    }
    const result = simpleCase(form, complete)
    return { ...result, payload: { kind: 'COGNITIVE_ABILITY_MEMORY_SPEED_V1', bindingHash, formHash: form.formHash, state: result.state } }
  }
  const cases = { golden: build(true), insufficient: build(false) }
  return {
    bytes, config,
    payload: (complete: boolean) => cases[complete ? 'golden' : 'insufficient'].payload,
    expected: (complete: boolean) => {
      const { metrics, timingInvalid } = cases[complete ? 'golden' : 'insufficient']
      return { score: 0, showProductIndex: false, metrics, qualityFlags: { missing: false, pending: false, timingInvalid } }
    },
    environmentKey: 'COGNITIVE_ABILITY_PRIVATE_MEMORY_DIR' as const,
  }
}
