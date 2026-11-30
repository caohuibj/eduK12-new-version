import { cards, gradeNames, type GradeBand, type Form } from './bank'
export const oralTaskKey = 'hanziwordreading'
export const bankVersion = 'mandarin-oral-word-identification-r1' as const
export const orderVersion = 'oral-word-balanced-kind-shuffle-r1' as const
export type Profile = 'experience' | 'standard' | 'research'
export function profileConfig(profile: Profile) {
  return { profile, totalTrials: profile === 'experience' ? (6 as const) : (12 as const) }
}
export const configVersionFor = (gradeBand: GradeBand, form: Form) =>
  '1.0.0-' + gradeBand + '-' + form.toLowerCase()
export const makeConfig = (gradeBand: GradeBand, form: Form, profile: Profile) => ({
  gradeBand,
  form,
  bankVersion,
  ...profileConfig(profile),
  report: { reportVersion: '3.0.0' as const, referenceMode: 'none' as const },
})
export type OralConfig = ReturnType<typeof makeConfig>
export const bandKeys = Object.keys(gradeNames) as GradeBand[]
export const forms: Form[] = ['A', 'B']
export const configIds = bandKeys.flatMap((b) => forms.map((f) => configVersionFor(b, f)))
export type Background = {
  mandarinExposure: 'regular' | 'occasional' | 'unknown'
  priorForm: 'first' | 'seen' | 'unknown'
}
export type Outcome = 'correct' | 'self_corrected' | 'error' | 'no_response' | 'uncertain'
export type ErrorKind = 'syllable_or_word' | 'tone' | 'partial' | 'other'
export type RawOralTrial = {
  phase: 'test'
  itemId: string
  gradeBand: GradeBand
  form: Form
  bankVersion: typeof bankVersion
  outcome: Outcome
  acceptedReading: number | null
  errorKind: ErrorKind | null
  background: Background
}
export function formalOrder(config: OralConfig, seed: string) {
  let state = 2166136261
  const source = orderVersion + '|' + config.gradeBand + '|' + config.form + '|' + seed
  for (let i = 0; i < source.length; i++) state = Math.imul(state ^ source.charCodeAt(i), 16777619)
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  function shuffle<T>(values: T[]) {
    const copy = [...values]
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1))
      const previous = copy[i]
      copy[i] = copy[j]
      copy[j] = previous
    }
    return copy
  }
  const sourceCards = cards[config.gradeBand][config.form]
  const count = config.totalTrials / 2
  return shuffle(
    ['character', 'word'].flatMap((kind) =>
      shuffle(sourceCards.filter((row) => row.kind === kind)).slice(0, count),
    ),
  )
}
