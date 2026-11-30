import { canonicalHash } from '../../assessment-runtime/canonical'
import { seededRandom, shuffleInPlace } from '../../cognitive/randomization-primitives'
import type { MemorySpeedMaterial } from './materials'
import { createMemorySpeedProtocol, memorySpeedError, memorySpeedIdSchema, type MemorySpeedProtocolInput } from './protocol'

const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const letters = [...'ACDFGHJKLMNPRSTVXY']
const sortDigits = (values: readonly number[]) => [...values].sort((a, b) => a - b)
const same = <T>(left: readonly T[], right: readonly T[]) => left.every((value, index) => value === right[index])
const consecutive = (values: readonly number[]) => values.some((value, index) => index > 1
  && Math.abs(value - values[index - 1]) === 1 && value - values[index - 1] === values[index - 1] - values[index - 2])
const mostCommon = <T>(values: readonly T[]) =>
  Math.max(...[...new Set(values)].map(value => values.filter(single => single === value).length))

/** Offline engineering candidates. Material review and mode-specific approval still govern use. */
export function generateAuditoryMemoryCandidates(input: {
  protocol: MemorySpeedProtocolInput
  candidatePrefix: string
  seed: string
}): { items: MemorySpeedMaterial[]; practice: MemorySpeedMaterial[] } {
  const protocol = createMemorySpeedProtocol(input.protocol)
  if (!protocol.runRequirements.audio) memorySpeedError('The auditory candidate generator requires an auditory memory task')
  const { taskId, ageBand, design } = protocol
  const prefix = memorySpeedIdSchema.max(65).parse(input.candidatePrefix)
  const random = seededRandom(input.seed, [taskId, ageBand, prefix].join('/'))
  const sampled = <T>(source: readonly T[], size: number) => shuffleInPlace([...source], random).slice(0, size)
  const sampleDigits = (size: number) => Array.from({ length: size }, () => digits[Math.floor(random() * digits.length)])
  type Plan = { size: number; repeat?: boolean; span?: number }
  const plan: Plan[] = taskId === 'T16' ? design.runningSpans.flatMap(span =>
    sampled(Array.from({ length: 13 - Math.max(5, span + 2) }, (_, index) => Math.max(5, span + 2) + index), 4)
      .map(size => ({ size, span })))
    : design.fixedLengths.flatMap(size => [{ size }, { size }])
  if (taskId === 'T14') {
    const eligible = sampled(plan.flatMap((row, index) => row.size > 2 ? [index] : []), plan.length / 2)
    for (const index of eligible) plan[index].repeat = true
  }
  const used = new Set<string>()
  const getCandidate = (entry: Plan, itemId: string): MemorySpeedMaterial => {
    for (let attempt = 0; attempt < 2000; attempt += 1) {
      if (taskId === 'T15') {
        const digitCount = Math.floor(entry.size / 2) + (entry.size % 2 && random() < 0.5 ? 1 : 0)
        const sequence = shuffleInPlace<string | number>([
          ...sampleDigits(digitCount), ...sampled(letters, entry.size - digitCount),
        ], random)
        const sorted = [...sortDigits(sequence.filter(value => typeof value === 'number')), ...sequence.filter(value => typeof value === 'string').sort()]
        const key = JSON.stringify(sequence)
        if (same(sequence, sorted) || used.has(key)) continue
        used.add(key)
        return { itemId, familyId: itemId, stimulusHash: canonicalHash(sequence), kind: 'letter-number-sequence', sequence }
      }
      const repeated = entry.repeat === true
      const sample = taskId === 'T14' ? sampled(digits, entry.size - Number(repeated)) : sampleDigits(entry.size)
      if (repeated) sample.push(sample[Math.floor(random() * sample.length)])
      const sequence = shuffleInPlace(sample, random)
      const key = JSON.stringify(sequence)
      if (used.has(key) || consecutive(sequence) || mostCommon(sequence) > 3
        || (sequence.length >= 7 && sequence[0] === 1 && [3, 5, 6, 7, 8, 9].includes(sequence[1]))
        || (sequence.length >= 4 && sequence[0] === 2 && sequence[1] === 0 && sequence[2] <= 2)) continue
      if (taskId === 'T13' && same(sequence, [...sequence].reverse())) continue
      if (taskId === 'T14') {
        const sorted = sortDigits(sequence)
        if (same(sequence, sorted) || (sequence.length > 2 && same(sequence, [...sorted].reverse()))) continue
      }
      if (entry.span !== undefined) {
        const target = sequence.slice(-entry.span)
        const prefix = sequence.slice(0, -entry.span)
        if (new Set(target).size === 1 || target.filter(value => prefix.includes(value)).length > Math.ceil(entry.span / 2)) continue
      }
      used.add(key)
      return { itemId, familyId: itemId, stimulusHash: canonicalHash(sequence), kind: 'digit-sequence', sequence,
        ...(entry.span === undefined ? {} : { span: entry.span }) }
    }
    memorySpeedError('Offline candidate generation could not satisfy the frozen blueprint')
  }
  const items = plan.map((row, index) => getCandidate(row, [prefix, 'f', index + 1].join('-')))
  const practicePlan = taskId === 'T16' ? [{ size: 5, span: design.runningSpans[0] }, { size: 6, span: design.runningSpans[0] }]
    : [{ size: design.fixedLengths[0] }, { size: design.fixedLengths[1] ?? design.fixedLengths[0] }]
  const practice = practicePlan.map((row, index) => getCandidate(row, [prefix, 'p', index + 1].join('-')))
  return { practice, items }
}
