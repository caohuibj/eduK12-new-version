/** Each 17-item block is an Euler circuit on the four (cue level, required key) states.
 * Its 16 scored transitions include each directed pair of states exactly once. */
export const scheduleVersion = 'hierarchicalshift-euler4-v1'
export const blockSize = 17
export const cueMs = 400
export const windowMs = 2000
export const minimumRtMs = 150
export type Shape = 'circle' | 'square'
export type Level = 'global' | 'local'
export interface Item {
  id: string
  level: Level
  global: Shape
  local: Shape
}
export const required = (item: Item): 0 | 1 => (item[item.level] === 'circle' ? 0 : 1)
function random(seed: string) {
  let state = 2166136261
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619)
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}
function card(id: string, state: number, congruent: boolean): Item {
  const level = state < 2 ? 'global' : 'local',
    target: Shape = state % 2 === 0 ? 'circle' : 'square'
  const other = congruent ? target : target === 'circle' ? 'square' : 'circle'
  return { id, level, global: level === 'global' ? target : other, local: level === 'local' ? target : other }
}
export function formalPlan(seed: string, total: number): Item[] {
  if (!seed || ![17, 34, 51].includes(total)) throw Error('无效的层级图形种子或正式题量')
  const next = random(scheduleVersion + '/' + seed),
    out: Item[] = []
  for (let group = 0; group < total / blockSize; group++) {
    const edges = Array.from({ length: 4 }, () => {
      const v = [0, 1, 2, 3]
      for (let i = 3; i > 0; i--) {
        const j = Math.floor(next() * (i + 1))
        ;[v[i], v[j]] = [v[j], v[i]]
      }
      return v
    })
    const stack = [Math.floor(next() * 4)],
      circuit: number[] = []
    while (stack.length) {
      const from = stack[stack.length - 1],
        to = edges[from].pop()
      if (to === undefined) circuit.push(stack.pop()!)
      else stack.push(to)
    }
    circuit.reverse()
    const parity = Array.from({ length: 8 }, () => next() < 0.5)
    circuit.forEach((state, i) => {
      const prev = circuit[Math.max(0, i - 1)],
        cell = (prev >> 1) * 4 + (state >> 1) * 2 + Number(prev % 2 === state % 2)
      const congruent = i === 0 ? next() < 0.5 : parity[cell]
      if (i) parity[cell] = !parity[cell]
      const item = card('b' + group + 't' + i + '-' + state + '-' + Number(congruent), state, congruent)
      out.push(item)
    })
  }
  return out
}
export function practicePlan(seed: string, round: number) {
  const next = random('hierarchicalshift-practice/' + seed)
  const forms = [[0, 3, 2, 1], [3, 0, 1, 2], [1, 2, 0, 3]]
  const form = forms[(Math.floor(next() * forms.length) + round) % forms.length]
  const remap = Math.floor(next() * 4)
  return form.map((state, i) => card('practice-' + round + '-' + i, state ^ remap, i === 3))
}
