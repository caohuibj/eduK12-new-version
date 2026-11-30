import { expectedSpatialPositions, type MemorySpeedForm, type MemorySpeedMaterialOf } from './materials'
import {
  assertMemorySpeedExposure, emptyMemorySpeedStatusCounts, type indexMemorySpeedObservations,
} from './observations'
import { memorySpeedError } from './protocol'

type Lookup = ReturnType<typeof indexMemorySpeedObservations>
type Sequence = readonly (string | number)[]
type SequenceItem = MemorySpeedMaterialOf<'digit-sequence' | 'letter-number-sequence' | 'visual-sequence'>

const matches = (left: Sequence, right: Sequence) => left.length === right.length && left.every((value, index) => value === right[index])
const increasing = (values: Sequence) => values.every((value, index) => index === 0 || value >= values[index - 1])
const numeric = <T>(values: readonly T[]) => values.filter(value => typeof value === 'number') as number[]
const alphabetic = <T>(values: readonly T[]) => values.filter(value => typeof value === 'string') as string[]

function expectedSequence(form: MemorySpeedForm, item: SequenceItem): Sequence {
  switch (form.protocol.taskId) {
    case 'T13': return [...item.sequence].reverse()
    case 'T14': return numeric(item.sequence).sort((a, b) => a - b)
    case 'T15': return [...numeric(item.sequence).sort((a, b) => a - b), ...alphabetic(item.sequence).sort()]
    case 'T16':
      if (item.kind !== 'digit-sequence' || item.span === undefined) memorySpeedError('Running digits span is absent')
      return item.sequence.slice(-item.span)
    default: return item.sequence
  }
}

function minimumSequenceExposure(form: MemorySpeedForm, item: SequenceItem): number {
  const { pacingMs, presentationMs, isiMs, maskMs } = form.protocol.timing
  if (item.kind === 'visual-sequence') return item.sequence.length * (presentationMs! + isiMs!) - isiMs! + maskMs!
  const lastToken = item.sequence[item.sequence.length - 1]
  const lastAsset = form.audioManifest?.assets.find(asset => asset.token === lastToken)
  return (item.sequence.length - 1) * pacingMs! + (lastAsset?.durationMs ?? 500)
}

export function scoreSequences(form: MemorySpeedForm, observation: Lookup) {
  const counts = emptyMemorySpeedStatusCounts()
  const bySpan = new Map<number, { correct: number; valid: number }>()
  let completeCorrect = 0
  let positionCorrect = 0
  let totalPositions = 0
  let identityCorrect = 0
  let intrusions = 0
  let forwardInsteadOfBackward = 0
  let groupingErrors = 0
  let sortingErrors = 0
  let maxSpan = 0
  for (const item of form.items as readonly SequenceItem[]) {
    const row = observation(item.itemId)
    counts[row?.status ?? 'NOT_PRESENTED'] += 1
    if (row?.status !== 'VALID') continue
    assertMemorySpeedExposure(row, minimumSequenceExposure(form, item))
    if (row.response.kind !== 'digit-sequence' && row.response.kind !== 'letter-number-sequence' && row.response.kind !== 'visual-sequence') {
      memorySpeedError('Sequence trial requires a sequence response')
    }
    const actual = row.response.values.map(value => typeof value === 'string' && item.kind === 'letter-number-sequence' ? value.toUpperCase() : value)
    const expected = expectedSequence(form, item)
    const correct = matches(actual, expected)
    const span = expected.length
    const current = bySpan.get(span) ?? { correct: 0, valid: 0 }
    bySpan.set(span, { correct: current.correct + Number(correct), valid: current.valid + 1 })
    completeCorrect += Number(correct)
    positionCorrect += expected.filter((value, position) => value === actual[position]).length
    totalPositions += expected.length
    if (correct) maxSpan = Math.max(maxSpan, span)
    if (form.protocol.taskId === 'T13' && !correct && matches(actual, item.sequence)) forwardInsteadOfBackward += 1
    if (form.protocol.taskId === 'T15') {
      const firstLetter = actual.findIndex(value => typeof value === 'string')
      if (firstLetter >= 0 && actual.slice(firstLetter).some(value => typeof value === 'number')) groupingErrors += 1
      if (!increasing(numeric(actual)) || !increasing(alphabetic(actual))) sortingErrors += 1
    }
    if (form.protocol.taskId === 'T16') {
      const past = item.sequence.slice(0, -span)
      intrusions += actual.filter(value => !expected.includes(value) && (past as Sequence).includes(value)).length
    }
    if (item.kind === 'visual-sequence') {
      const recalled = actual as string[]
      if (new Set(recalled).size !== recalled.length || recalled.some(value => !item.responsePool.includes(value))) {
        memorySpeedError('Visual sequence response contains repeated or unknown alternatives')
      }
      identityCorrect += recalled.filter(value => item.sequence.includes(value)).length
      intrusions += recalled.filter(value => !item.sequence.includes(value)).length
    }
  }
  const hasValid = counts.VALID > 0
  const asValid = (value: number) => hasValid ? value : null
  return {
    raw: {
      kind: 'sequence' as const, mode: form.protocol.mode, completeCorrect: asValid(completeCorrect),
      validTrials: counts.VALID, positionCorrect: asValid(positionCorrect), totalPositions, maxSpan: asValid(maxSpan),
      identityCorrect: form.protocol.taskId === 'T17' ? asValid(identityCorrect) : null,
      intrusions: ['T16', 'T17'].includes(form.protocol.taskId) ? asValid(intrusions) : null,
      forwardInsteadOfBackward: form.protocol.taskId === 'T13' ? asValid(forwardInsteadOfBackward) : null,
      groupingErrors: form.protocol.taskId === 'T15' ? asValid(groupingErrors) : null,
      sortingErrors: form.protocol.taskId === 'T15' ? asValid(sortingErrors) : null,
      bySpan: [...bySpan.entries()].map(([span, row]) => ({ span, ...row })).sort((left, right) => left.span - right.span),
    },
    counts,
    flags: {
      unevenSpanPerformance: hasValid && [...bySpan.entries()].some(([span, row]) => span < maxSpan && row.correct === 0),
    },
  }
}

export function scoreSpatial(form: MemorySpeedForm, observation: Lookup) {
  const counts = emptyMemorySpeedStatusCounts()
  const ruleScores = form.protocol.design.rules.map(rule => ({
    rule, completeCorrect: 0, validTrials: 0, hits: 0, targets: 0, falseAlarms: 0, distractors: 0,
  }))
  let correct = 0
  for (const item of form.items as readonly MemorySpeedMaterialOf<'spatial-grid'>[]) {
    const row = observation(item.itemId)
    counts[row?.status ?? 'NOT_PRESENTED'] += 1
    if (row?.status !== 'VALID') continue
    const { presentationMs, isiMs } = form.protocol.timing
    assertMemorySpeedExposure(row, presentationMs! * 2 + isiMs!)
    if (row.response.kind !== 'spatial-grid') memorySpeedError('Spatial trial requires a grid response')
    const selected = row.response.positions
    const bounds = item.gridSize ** 2
    if (new Set(selected).size !== selected.length || selected.some(position => position >= bounds)) {
      memorySpeedError('Spatial response contains a repeated or out-of-grid cell')
    }
    const targets = expectedSpatialPositions(item)
    const hits = selected.filter(value => targets.includes(value)).length
    const exact = Number(hits === targets.length && selected.length === targets.length)
    const summary = ruleScores.find(row => row.rule === item.rule)!
    summary.completeCorrect += exact
    summary.validTrials += 1
    summary.hits += hits
    summary.targets += targets.length
    summary.falseAlarms += selected.length - hits
    summary.distractors += bounds - targets.length
    correct += exact
  }
  return {
    raw: {
      kind: 'spatial' as const, completeCorrect: counts.VALID ? correct : null, validTrials: counts.VALID,
      byRule: ruleScores.map(row => ({ ...row, completeCorrect: row.validTrials ? row.completeCorrect : null,
        hitRate: row.targets ? row.hits / row.targets : null,
        falseAlarmRate: row.distractors ? row.falseAlarms / row.distractors : null })),
    },
    counts,
    flags: {},
  }
}
