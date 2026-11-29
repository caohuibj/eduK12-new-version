import { seededRandom, shuffleInPlace } from '../randomization-primitives'
export type MonitoringTask = 'posterroradjustment' | 'errorawareness'
export type Side = 0 | 1
export interface ArrowItem {
  center: Side
  congruent: boolean
}
export const blockSize = 32
export const trialCounts = [32, 96, 192] as const
export const responseWindow = 900
export const ratingWindow = 4000
export function materialVersion(task: MonitoringTask) {
  return task + '-central-arrows-v1'
}
function makeBlock(): ArrowItem[] {
  return Array.from({ length: blockSize }, (_, i) => ({ center: i % 2 === 0 ? 0 : 1, congruent: i % 4 < 2 }))
}
export function schedule(task: MonitoringTask, seed: string, total: number): ArrowItem[] {
  if (!seed || !trialCounts.some((n) => n === total)) throw Error('箭头测验缺少冻结种子或题数有误')
  const draw = seededRandom(seed, materialVersion(task))
  const out: ArrowItem[] = []
  while (out.length < total) out.push(...shuffleInPlace(makeBlock(), draw))
  return out
}
export function practice(task: MonitoringTask, seed: string, round: number): ArrowItem[] {
  const draw = seededRandom(seed, task + '-practice')
  const orders = shuffleInPlace(['0011', '0101', '0110', '1001', '1010', '1100'], draw)
  const firstCongruent = [draw() < 0.5, draw() < 0.5]
  return [...orders[round % orders.length]].map((key) => {
    const center: Side = key === '0' ? 0 : 1
    const congruent = firstCongruent[center]
    firstCongruent[center] = !congruent
    return { center, congruent }
  })
}
export function arrows(q: ArrowItem) {
  const center = q.center ? '→' : '←'
  const flank = q.congruent ? center : q.center ? '←' : '→'
  return [flank, flank, center, flank, flank].join(' ')
}
export function timing(training: boolean) {
  return { fixMs: 200, cueMs: 120, gapMs: 0, windowMs: training ? 2500 : responseWindow }
}
