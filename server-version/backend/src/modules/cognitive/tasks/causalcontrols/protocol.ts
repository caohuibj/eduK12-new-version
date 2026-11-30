export const orderVersion = 'causalcontrols-balanced-blocks-v1'
export const bankVersion = 'causalcontrols-zh-original-v1'
const groups = {
  primary: [
    ['c01', 'c05', 'c09'],
    ['c02', 'c06', 'c10'],
    ['c03', 'c07', 'c11'],
    ['c04', 'c08', 'c12'],
  ],
} as const
export type Band = keyof typeof groups
export const gradeBands: Record<
  Band,
  { label: string; minimumGrade: number; maximumGrade: number; version: string }
> = { primary: { label: '小学三至六年级', minimumGrade: 3, maximumGrade: 6, version: '1.0.0' } }
export const profileCounts = { experience: 4, standard: 8, research: 12 } as const
export const gradeConfig = (band: Band) => ({
  band,
  bankVersion,
  minimumGrade: gradeBands[band].minimumGrade,
  maximumGrade: gradeBands[band].maximumGrade,
  totalTrials: profileCounts.standard as number,
  report: { reportVersion: '3.0.0' as const, referenceMode: 'none' as const },
})
// Each block draws one unused story from each condition before the next block starts.
function shuffle<T>(items: readonly T[], lane: string): T[] {
  let state = 2166136261
  for (const character of lane) state = Math.imul(state ^ character.charCodeAt(0), 16777619)
  state ||= 1
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    const j = Math.floor(((state >>> 0) / 4294967296) * (i + 1))
    const old = copy[i]
    copy[i] = copy[j]
    copy[j] = old
  }
  return copy
}
export function itemOrder(band: Band, total: number, seed: string): string[] {
  if (
    !seed ||
    !Object.values(profileCounts).some((v) => v === total) ||
    !Object.prototype.hasOwnProperty.call(groups, band)
  )
    throw Error('Invalid frozen story schedule')
  const pools = groups[band].map((ids, index) => shuffle<string>(ids, seed + ':' + band + ':pool:' + index))
  const order: string[] = []
  for (let block = 0; order.length < total; block++)
    order.push(
      ...shuffle(
        pools.map((ids) => ids[block]),
        seed + ':block:' + block,
      ),
    )
  return order
}
export const isBand = (value: unknown): value is Band =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(groups, value)
