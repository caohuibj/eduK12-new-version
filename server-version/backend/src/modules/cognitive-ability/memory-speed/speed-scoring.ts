import { expectedSearchAnswer, type MemorySpeedForm, type MemorySpeedMaterialOf } from './materials'
import {
  assertMemorySpeedResponseWindow, emptyMemorySpeedStatusCounts, memorySpeedFormWindowId, memorySpeedTimingSchema,
  type indexMemorySpeedObservations, type MemorySpeedTimingWindow, type MemorySpeedStatus,
} from './observations'
import { memorySpeedError } from './protocol'

type Lookup = ReturnType<typeof indexMemorySpeedObservations>
const incomplete = (window: MemorySpeedTimingWindow) =>
  window.disposition === 'interrupted' || window.disposition === 'invalid-timing' || window.disposition === 'withdrawn'
const duration = (window: MemorySpeedTimingWindow) => window.closedAtMs - window.openedAtMs
const rate = (count: number, total: number) => total > 0 ? count / total : null

function timingWindows(form: MemorySpeedForm, rawTiming: unknown) {
  if (rawTiming === undefined || rawTiming === null) return new Map<string, MemorySpeedTimingWindow>()
  const timing = memorySpeedTimingSchema.parse(rawTiming)
  const singleBlock = form.protocol.taskId === 'T19' || form.protocol.taskId === 'T20'
  const allowedBlocks = new Set(singleBlock ? [memorySpeedFormWindowId] : form.items.map(item => item.itemId))
  const windows = new Map<string, MemorySpeedTimingWindow>()
  const fixedMs = form.protocol.timing.fixedDurationMs
  for (const window of timing.windows) {
    if (timing.formHash !== form.formHash || !allowedBlocks.has(window.blockId) || windows.has(window.blockId)
      || duration(window) < 0 || (!incomplete(window) && duration(window) === 0)
      || (fixedMs !== null && (duration(window) > fixedMs || (!incomplete(window) && duration(window) !== fixedMs)))) {
      memorySpeedError('Timing evidence does not match the frozen form or duration')
    }
    windows.set(window.blockId, window)
  }
  const ordered = form.items.flatMap(item => windows.get(item.itemId) ?? [])
  if (ordered.some((window, index) => index > 0 && ordered[index - 1].closedAtMs > window.openedAtMs)) {
    memorySpeedError('Timed sheets overlap or were served out of form order')
  }
  return windows
}

export function scoreCodingOrSearch(form: MemorySpeedForm, lookup: Lookup, timing: unknown) {
  const window = timingWindows(form, timing).get(memorySpeedFormWindowId)
  const counts = emptyMemorySpeedStatusCounts()
  let eligible = Boolean(window && !incomplete(window))
  let correct = 0
  let changed = 0
  let hits = 0
  let falseAlarms = 0
  let positiveAnswered = 0
  let negativeAnswered = 0
  let omissions = 0
  let prefixEnded = false
  let lastPresentedAt = -1
  let lastResponseAt = -1
  const coding = form.protocol.taskId === 'T19'
  for (const item of form.items as readonly MemorySpeedMaterialOf<'coding' | 'search'>[]) {
    const row = lookup(item.itemId)
    const status = row?.status ?? 'NOT_PRESENTED'
    counts[status] += 1
    if (row?.presentedAtMs === undefined) {
      prefixEnded = true
    } else {
      if (!window || prefixEnded || row.presentedAtMs < lastPresentedAt || row.presentedAtMs < lastResponseAt
        || row.presentedAtMs < window.openedAtMs || row.presentedAtMs >= window.closedAtMs) {
        memorySpeedError('Timed rows must be presented in the frozen prefix within the attempt window')
      }
      lastPresentedAt = row.presentedAtMs
    }
    if (status === 'INVALID_TECH' || status === 'INVALID_PROTOCOL' || status === 'WITHDRAWN') eligible = false
    if (status === 'SKIPPED' && row?.presentedAtMs !== undefined) omissions += 1
    if (row?.status !== 'VALID') continue
    if (!window || row.responseAtMs === window.closedAtMs) memorySpeedError('Response reached or exceeded the fixed deadline')
    assertMemorySpeedResponseWindow(row, window)
    lastResponseAt = row.responseAtMs!
    if (item.kind === 'coding' && row.response.kind === 'coding') {
      const { answer, firstAnswer, correctionCount } = row.response
      const backwards = form.protocol.mode === 'symbol-to-digit'
      const output = (pair: NonNullable<MemorySpeedForm['codingMapping']>[number]) => backwards ? String(pair.digit) : pair.symbol
      const mapping = form.codingMapping!
      if (!mapping.some(pair => output(pair) === answer) || (firstAnswer !== undefined && !mapping.some(pair => output(pair) === firstAnswer))
        || (correctionCount === 0 && firstAnswer !== undefined && firstAnswer !== answer)
        || (correctionCount > 0 && firstAnswer === undefined)) {
        memorySpeedError('Recorded coding response is outside the frozen mapping or correction contract')
      }
      const expected = mapping.find(pair => (backwards ? pair.symbol : String(pair.digit)) === item.cue)!
      correct += Number(output(expected) === answer)
      changed += correctionCount
    } else if (item.kind === 'search' && row.response.kind === 'search') {
      const expected = expectedSearchAnswer(item)
      correct += Number(row.response.present === expected)
      if (expected) {
        positiveAnswered += 1
        hits += Number(row.response.present)
      } else {
        negativeAnswered += 1
        falseAlarms += Number(row.response.present)
      }
    } else {
      memorySpeedError('Timed row response differs from its frozen task')
    }
  }
  const eligibleDuration = eligible && window ? duration(window) : null
  return {
    raw: {
      kind: coding ? 'coding' as const : 'search' as const,
      correctCount: eligible ? correct : null, descriptiveCorrect: counts.VALID ? correct : null,
      wrongCount: counts.VALID ? counts.VALID - correct : null, answered: counts.VALID,
      accuracy: rate(correct, counts.VALID), elapsedMs: eligibleDuration,
      correctPerMinute: eligibleDuration ? correct * 60_000 / eligibleDuration : null,
      skipped: omissions, unreached: counts.NOT_PRESENTED,
      corrections: coding && counts.VALID ? changed : null,
      hits: !coding && positiveAnswered ? hits : null,
      hitRate: !coding ? rate(hits, positiveAnswered) : null,
      falseAlarms: !coding && negativeAnswered ? falseAlarms : null,
      falseAlarmRate: !coding ? rate(falseAlarms, negativeAnswered) : null,
    },
    counts,
    flags: { timingInvalid: Boolean(window) && !eligible },
  }
}

export function scoreCancellation(form: MemorySpeedForm, lookup: Lookup, timing: unknown) {
  const windows = timingWindows(form, timing)
  const counts = emptyMemorySpeedStatusCounts()
  const blocks = (form.items as readonly MemorySpeedMaterialOf<'cancellation'>[]).map(item => {
    const row = lookup(item.itemId)
    const window = windows.get(item.itemId)
    const status = row?.status ?? 'NOT_PRESENTED'
    counts[status] += 1
    const targetPositions = new Set(item.cells.flatMap((value, index) => item.targets.includes(value) ? [index] : []))
    const signals = {
      layout: item.layout, targets: targetPositions.size, distractors: item.cells.length - targetPositions.size,
      status: status as MemorySpeedStatus,
    }
    if (row?.status !== 'VALID') {
      return { ...signals, hits: null, falseAlarms: null, hitRate: null, falseAlarmRate: null, elapsedMs: null, hitsPerMinute: null }
    }
    if (!window || row.response.kind !== 'cancellation') memorySpeedError('Cancellation requires a timed sheet and selection response')
    // The final selection is snapshotted at the deadline after all allowed mutations end.
    assertMemorySpeedResponseWindow(row, { ...window, disposition: 'complete' })
    const selected = new Set(row.response.selected)
    if ([...selected].some(position => position >= item.cells.length)) memorySpeedError('Cancellation response is outside the frozen grid')
    const hits = [...selected].filter(position => targetPositions.has(position)).length
    const falseAlarms = selected.size - hits
    const elapsedMs = incomplete(window) ? null : duration(window)
    return { ...signals, hits, falseAlarms, hitRate: rate(hits, signals.targets),
      falseAlarmRate: rate(falseAlarms, signals.distractors), elapsedMs,
      hitsPerMinute: elapsedMs ? hits * 60_000 / elapsedMs : null }
  })
  return { raw: { kind: 'cancellation' as const, blocks }, counts,
    flags: { timingInvalid: [...windows.values()].some(incomplete) || counts.INVALID_TECH + counts.INVALID_PROTOCOL > 0 } }
}

export function scoreNaming(form: MemorySpeedForm, lookup: Lookup, timing: unknown) {
  const windows = timingWindows(form, timing)
  const counts = emptyMemorySpeedStatusCounts()
  const blocks = (form.items as readonly MemorySpeedMaterialOf<'naming'>[]).map(item => {
    const row = lookup(item.itemId)
    const window = windows.get(item.itemId)
    const status = row?.status ?? 'NOT_PRESENTED'
    counts[status] += 1
    const sheet = { itemCount: item.cells.length, status: status as MemorySpeedStatus }
    if (row?.status !== 'VALID') {
      return { ...sheet, reached: null, firstCorrect: null, selfCorrected: null, wrong: null, omitted: null, uncertain: null,
        elapsedMs: null, correctPerSecond: null, complete: false, conditions: null }
    }
    if (!window || row.response.kind !== 'naming') memorySpeedError('Naming requires a timed examiner sheet and observed marks')
    assertMemorySpeedResponseWindow(row, { ...window, disposition: 'complete' })
    const { marks } = row.response
    if (marks.length > item.cells.length || (window.disposition === 'complete' && marks.length !== item.cells.length)) {
      memorySpeedError('Observed marks do not match the reached naming cells')
    }
    const firstCorrect = marks.filter(mark => mark === 'correct').length
    const selfCorrected = marks.filter(mark => mark === 'corrected').length
    const uncertain = marks.filter(mark => mark === 'uncertain').length
    const complete = window.disposition === 'complete' && uncertain === 0
    const elapsedMs = incomplete(window) ? null : duration(window)
    const conditions = form.protocol.taskId === 'T22' && complete
      ? (['1-4', '5-6'] as const).map(condition => {
        const relevant = marks.filter((_mark, index) => (item.cells[index].quantity! <= 4) === (condition === '1-4'))
        return { condition, observed: relevant.length,
          correct: relevant.length >= 6 ? relevant.filter(mark => mark === 'correct' || mark === 'corrected').length : null }
      }) : null
    return { ...sheet, reached: marks.length, firstCorrect, selfCorrected,
      wrong: marks.filter(mark => mark === 'error').length, omitted: marks.filter(mark => mark === 'omitted').length,
      uncertain, elapsedMs, correctPerSecond: complete && elapsedMs ? (firstCorrect + selfCorrected) * 1000 / elapsedMs : null,
      complete, conditions }
  })
  return { raw: { kind: 'naming' as const, mode: form.protocol.mode, blocks }, counts,
    flags: { timingInvalid: [...windows.values()].some(incomplete) || counts.INVALID_TECH + counts.INVALID_PROTOCOL > 0 } }
}
