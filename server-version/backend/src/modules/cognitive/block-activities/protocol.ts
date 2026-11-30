import { seededRandom, shuffleInPlace } from '../randomization-primitives'
export interface Option {
  value: string
  label: string
}
export interface Prompt {
  id: string
  title: string
  text?: string
  picture?: string
  clip?: { id: string; ms: number }
  options?: Option[]
  entry?: boolean
  duration?: number
  expected?: string
  explain?: string
}
export interface Recorded {
  id: string
  stimulus: string
  value: string
  shown: number
  responded: number | null
  ended: number
  interrupted: boolean
}
export type Program<T> = Generator<Prompt, T, string>
export type Activity<T> = (seed: string, block: number, training: boolean) => Program<T>
export function shuffled<T>(items: readonly T[], seed: string, lane: string) {
  return shuffleInPlace([...items], seededRandom(seed, lane))
}
export const option = (value: string, label: string): Option => ({ value, label })
export const labels = (items: string[]) => items.map((label, i) => option(String(i), label))
export function screen(id: string, title: string, options: Option[], text?: string): Prompt {
  return { id, title, options, text }
}
export function exposure(id: string, title: string, text: string, duration: number, picture?: string): Prompt {
  return { id, title, text, duration, picture }
}
export const likelihood = labels(['很没把握', '不太有把握', '比较有把握', '很有把握'])
export function normalize(value: string) {
  return value.normalize('NFKC').replace(/\s+/g, '').trim()
}
export function rankArea(positives: number[], negatives: number[]) {
  if (positives.length < 2 || negatives.length < 2) return null
  let wins = 0
  for (const p of positives) for (const n of negatives) wins += p > n ? 1 : p === n ? 0.5 : 0
  return wins / (positives.length * negatives.length)
}
// Preserve the presented stimulus and offered alternatives so a trace cannot silently move to a different seed.
export function stimulusOf(p: Prompt) {
  return JSON.stringify([
    p.title,
    p.text ?? '',
    p.picture ?? '',
    p.options?.map((o) => [o.value, o.label]) ?? [],
    p.duration ?? 0,
    ...(p.clip ? [p.clip.id,p.clip.ms] : []),
  ])
}
export function accepted(p: Prompt, value: string) {
  if (p.entry) return value === value.trim() && value.length <= 32
  if (p.options) return p.options.some((o) => o.value === value) || (!!p.duration && value === '')
  return value === ''
}
export function atStep<T>(program: Program<T>, events: readonly Recorded[]) {
  let step = program.next()
  for (const event of events) {
    if (
      step.done ||
      step.value.id !== event.id ||
      stimulusOf(step.value) !== event.stimulus ||
      !accepted(step.value, event.value)
    )
      throw Error('记录与冻结作业步骤不一致')
    step = program.next(event.value)
  }
  return step
}
