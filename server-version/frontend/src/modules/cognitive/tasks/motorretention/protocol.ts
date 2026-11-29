import { shuffled } from '../shared/block-activities/protocol'
export const material = 'five-key-motor-retention-v1'
const sequences = ['41324', '24314', '31423', '13243'] as const
export const practiceSequence = '12321',
  boutDuration = 20000,
  minDelay = 20 * 3600000,
  maxDelay = 36 * 3600000
export function sequencePlan(seed: string, visit: 1 | 2, n: number) {
  const [trained, transfer] = shuffled(sequences, seed, material)
  return Array.from({ length: n }, (_, i) => (visit === 1 || i % 4 === 0 || i % 4 === 3 ? trained : transfer))
}
export interface MotorBout {
  sequence: string
  elapsed: number
  keys: [number, string][]
}
export interface VisitRow {
  visit: 1 | 2
  status: 'complete' | 'interrupted' | 'no_return'
  intervalMs: number | null
  bouts: MotorBout[]
}
export function digestFields(row: VisitRow) {
  return [row.visit, row.status, row.intervalMs, row.bouts.map((b) => [b.sequence, b.elapsed, b.keys])]
}
