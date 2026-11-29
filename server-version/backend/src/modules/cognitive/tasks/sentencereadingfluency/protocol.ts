import { readingBanks, type GradeBand, type ReadingItem } from './bank'

export const bankVersion = 'zh-sentence-fluency-original-v1' as const
export const orderVersion = 'zh-sentence-fluency-balanced-eight-v1' as const
export type ReadingProfile = 'experience' | 'standard' | 'research'
export const gradeNames: Record<GradeBand, string> = { 'g1-2': '小学一至二年级', 'g3-4': '小学三至四年级', 'g5-6': '小学五至六年级' }
export const gradeMin: Record<GradeBand,number> = {'g1-2':1,'g3-4':3,'g5-6':5}
export const readingConfigVersion = (band: GradeBand) => '1.0.0-' + band
export function profileTiming(profile: ReadingProfile) {
  return { profile, windowMs: profile === 'experience' ? 60000 as const : 180000 as const }
}
export const readingConfig = (gradeBand: GradeBand, profile: ReadingProfile) => ({
  gradeBand, minimumGrade: gradeMin[gradeBand], maximumGrade: gradeMin[gradeBand] + 1, ...profileTiming(profile), bankVersion, totalTrials: 1 as const, itemLimit: 48 as const,
  report: { reportVersion: '3.0.0' as const, referenceMode: 'none' as const },
})
export type ReadingConfig = ReturnType<typeof readingConfig>
export type ReadingRow = {
  itemId: string
  onsetMs: number
  action: 'judgment' | 'skip' | 'unfinished'
  choice: boolean | null
  actionMs: number | null
}
export type ReadingEndReason = 'deadline' | 'bank_exhausted' | 'window_blur' | 'visibility_lost'
export type ReadingBlock = {
  phase: 'test'
  gradeBand: GradeBand
  bankVersion: typeof bankVersion
  startedAtPerfMs: number
  endedAtPerfMs: number
  responseDurationMs: number
  endReason: ReadingEndReason
  interrupted: boolean
  rows: ReadingRow[]
}

function randomFor(seed: string) {
  let value = 2166136261
  for (let i = 0; i < seed.length; i++) value = Math.imul(value ^ seed.charCodeAt(i), 16777619)
  return () => {
    value = (value + 0x6d2b79f5) | 0
    let t = Math.imul(value ^ (value >>> 15), value | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function shuffled(items: ReadingItem[], next: () => number) {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    const previous = result[i]; result[i] = result[j]; result[j] = previous
  }
  return result
}

/** Each completed octet has four true and four false sentences. Prefixes can vary. */
export function readingOrder(band: GradeBand, seed: string): ReadingItem[] {
  const rng = randomFor(orderVersion + ':' + band + ':' + seed)
  const bank = readingBanks[band]
  const yes = shuffled(bank.filter(item => item.truth), rng)
  const no = shuffled(bank.filter(item => !item.truth), rng)
  const order: ReadingItem[] = []
  for (let i = 0; i < yes.length; i += 4) {
    order.push(...shuffled([...yes.slice(i, i + 4), ...no.slice(i, i + 4)], rng))
  }
  return order
}
/** Bank admission permits simple Chinese characters and punctuation; only Han characters count as reading material. */
export const hanCount = (text: string) => (text.match(/\p{Script=Han}/gu) ?? []).length
