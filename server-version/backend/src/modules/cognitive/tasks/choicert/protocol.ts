export const responseKeys = ['D','F','J','K'] as const
export type ResponseKey = typeof responseKeys[number]
export type Condition = 2 | 4
export const icons: Record<ResponseKey, string> = { D: '圆形', F: '三角形', J: '正方形', K: '菱形' }
export const scheduleVersion = 'choicert-balanced-fnv-mulberry-v1'
export const windowMs = 2000
export const minimumRtMs = 150
export const activeKeys = (condition: Condition): readonly ResponseKey[] => condition === 2 ? ['D','K'] : responseKeys
export interface Stimulus { condition: Condition; target: ResponseKey; foreperiodMs: number }
function random(seed: string) {
  let state = 2166136261
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619) >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let n = Math.imul(state ^ (state >>> 15), 1 | state)
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n)
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296
  }
}
function block(condition: Condition, length: number, seed: string): Stimulus[] {
  const keys = activeKeys(condition)
  const rng = random(seed)
  const targets = Array.from({ length }, (_, i) => keys[i % keys.length])
  for (let i = targets.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[targets[i], targets[j]] = [targets[j], targets[i]]
  }
  return targets.map(target => ({ condition, target, foreperiodMs: 450 + Math.floor(rng() * 401) }))
}
export function formalPlan(seed: string, total: number): Stimulus[] {
  if (!seed || ![32, 64, 128].includes(total)) throw new Error('选择反应时需要冻结种子及32、64或128个正式试次')
  const order: Condition[] = random(seed + '/order')() < 0.5 ? [2,4,4,2] : [4,2,2,4]
  return order.flatMap((condition, i) => block(condition, total / 4, seed + '/formal/' + i))
}
export function practicePlan(seed: string, round: number): Stimulus[] {
  return ([2,4] as const).flatMap(condition => block(condition, 4, seed + '/practice/' + round + '/' + condition))
}
