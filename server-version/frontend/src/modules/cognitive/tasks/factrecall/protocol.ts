export const algorithm = 'fact-recall-four-domains-v1'
export const bankVersion = 'fact-recall-zh-original-v1'
export const bands = {
  lower: { label: '小学一至二年级', minimumGrade: 1, maximumGrade: 2, version: '1.0.0' },
  middle: { label: '小学三至四年级', minimumGrade: 3, maximumGrade: 4, version: '1.1.0' },
  upper: { label: '小学五至六年级', minimumGrade: 5, maximumGrade: 6, version: '1.2.0' },
} as const
export type Band = keyof typeof bands
export const isBand = (b: unknown): b is Band =>
  typeof b === 'string' && Object.prototype.hasOwnProperty.call(bands, b)
export const trialCounts = { experience: 4, standard: 8, research: 12 } as const
export const gradeConfig = (band: Band) => ({
  gradeBand: band,
  minimumGrade: bands[band].minimumGrade,
  maximumGrade: bands[band].maximumGrade,
  bankVersion,
  totalTrials: 8,
  report: { reportVersion: '3.0.0' as const, referenceMode: 'none' as const },
})
function generator(seed: string) {
  let state = 2166136261
  for (const character of seed) state = Math.imul(state ^ character.charCodeAt(0), 16777619)
  state ||= 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}
function shuffled<T>(values: readonly T[], seed: string): T[] {
  const result = [...values],
    next = generator(seed)
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    const old = result[i]
    result[i] = result[j]
    result[j] = old
  }
  return result
}
export function factOrder(band: Band, total: number, seed: string): string[] {
  if (!isBand(band) || !seed || ![4, 8, 12].includes(total)) throw Error('Invalid recall protocol')
  const pools = Array.from({ length: 4 }, (_, category) =>
    shuffled(
      Array.from({ length: 3 }, (_, i) => band[0] + String(category * 3 + i + 1).padStart(2, '0')),
      seed + ':' + band + ':' + category,
    ),
  )
  return Array.from({ length: total / 4 }, (_, block) =>
    shuffled(
      pools.map((p) => p[block]),
      seed + ':block:' + block,
    ),
  ).flat()
}
export const normalizeAnswer = (value: string) =>
  value
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/^[\s，。！？、,.!?"“”]+|[\s，。！？、,.!?"“”]+$/gu, '')
    .replace(/[\s\u3000]+/gu, '')
