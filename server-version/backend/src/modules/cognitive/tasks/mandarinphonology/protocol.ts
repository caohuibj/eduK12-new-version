import bank from './bank.json'

export const conditions = ['rime', 'tone', 'onset'] as const
export type Condition = (typeof conditions)[number]
export type Position = 1 | 2 | 3
export type Item = { id: string; condition: Condition; tokens: string[] }
export const labels: Record<Condition, string> = { rime: '韵母', tone: '声调', onset: '声母' }
export const practiceItems = bank.practice as Item[]
const items = bank.formal as Item[]

export function answerFor(item: Item): Position {
  const index = { onset: 1, rime: 2, tone: 3 }[item.condition]
  const sounds = item.tokens.map((token) => {
    const parts = /^(zh|ch|sh|[bpmfdtnlgkhjqxrzcs])([a-z]+)([1-4])$/.exec(token)
    if (!parts) throw Error('Unknown frozen syllable: ' + token)
    return parts[index]
  })
  const odd = sounds.findIndex((v) => sounds.filter((x) => x === v).length === 1)
  if (sounds.length !== 3 || new Set(sounds).size !== 2 || odd < 0) throw Error('Ambiguous item: ' + item.id)
  return (odd + 1) as Position
}

function shuffle<T>(values: readonly T[], seed: string) {
  let state = 2166136261
  for (const c of seed) state = Math.imul(state ^ c.charCodeAt(0), 16777619) >>> 0
  state ||= 1
  const result = [...values]
  for (let i = result.length - 1; i > 0; i--) {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    const j = Math.floor(((state >>> 0) / 4294967296) * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

/** Every nine items has one of each condition × odd position; profiles select whole blocks. */
export function formalItems(seed: string, total: number): Item[] {
  if (!seed || ![9, 18, 27].includes(total)) throw Error('Invalid phonology schedule')
  const pools = conditions.flatMap((condition) =>
    ([1, 2, 3] as const).map((position) =>
      shuffle(
        items.filter((i) => i.condition === condition && answerFor(i) === position),
        seed + ':' + condition + ':' + position,
      ),
    ),
  )
  const schedule: Item[] = []
  for (let block = 0; block < total / 9; block++)
    schedule.push(
      ...shuffle(
        pools.map((p) => p[block]),
        seed + ':block:' + block,
      ),
    )
  return schedule
}
