import { blockSize } from '../../error-monitoring/protocol'
import {
  arrowSchema,
  checkedRows,
  minObservations,
  outcome,
  type Observation,
  type ScoreInput,
} from '../../error-monitoring/schema'
type State = ReturnType<typeof outcome>
interface Transition {
  index: number
  stratum: string
  afterError: boolean
  correct: boolean
  rt: number
}
function transitions(rows: Observation[], states: State[]) {
  const all: Transition[] = []
  for (let i = 1; i < rows.length; i++) {
    if (i % blockSize === 0) continue
    const prev = rows[i - 1],
      curr = rows[i],
      p = states[i - 1],
      c = states[i]
    const interval = curr.startMs + curr.targetOnMs - (prev.startMs + prev.targetOnMs + (prev.rtMs ?? 0))
    if (
      (p !== 'correct' && p !== 'error') ||
      (c !== 'correct' && c !== 'error') ||
      prev.input !== curr.input ||
      interval < 220 ||
      interval > 650
    )
      continue
    const stratum = [
      Math.floor(i / blockSize),
      prev.congruent,
      curr.congruent,
      prev.center === curr.center,
      curr.input,
    ].join('/')
    all.push({ index: i, stratum, afterError: p === 'error', correct: c === 'correct', rt: curr.rtMs! })
  }
  return all
}
// Each control is used once per contrast. Closest trial in the same stratum wins, with earlier index breaking ties.
function match(rows: Transition[]) {
  const controls = rows.filter((x) => !x.afterError)
  const pairs: { after: Transition; control: Transition }[] = []
  for (const after of rows.filter((x) => x.afterError)) {
    const eligible = controls.filter((x) => x.stratum === after.stratum)
    eligible.sort(
      (a, b) => Math.abs(a.index - after.index) - Math.abs(b.index - after.index) || a.index - b.index,
    )
    const control = eligible[0]
    if (control) {
      pairs.push({ after, control })
      controls.splice(controls.indexOf(control), 1)
    }
  }
  return pairs
}
function median(values: number[]) {
  values.sort((a, b) => a - b)
  return (values[(values.length - 1) >> 1] + values[values.length >> 1]) / 2
}
export function score({ config, trials, randomSeed }: ScoreInput<Observation>) {
  const rows = checkedRows('posterroradjustment', config, randomSeed, trials, arrowSchema)
  const states = rows.map(outcome),
    list = transitions(rows, states)
  const accuracy = match(list),
    speed = match(list.filter((x) => x.correct))
  const count = (s: State) => states.filter((x) => x === s).length
  const errors = count('error'),
    answered = errors + count('correct'),
    excluded = count('excluded'),
    omissions = count('omitted')
  const afterRight = accuracy.filter((x) => x.after.correct).length,
    controlRight = accuracy.filter((x) => x.control.correct).length
  const metrics = {
    answeredCount: answered,
    errorCount: errors,
    omittedCount: omissions,
    excludedCount: excluded,
    eligiblePostErrors: list.filter((x) => x.afterError).length,
    accuracyPairs: accuracy.length,
    speedPairs: speed.length,
    afterCorrectCount: afterRight,
    controlCorrectCount: controlRight,
    accuracyDifference:
      accuracy.length >= minObservations ? (afterRight - controlRight) / accuracy.length : null,
    rtDifferenceMs:
      speed.length >= minObservations ? median(speed.map((x) => x.after.rt - x.control.rt)) : null,
  }
  return {
    score: 0,
    showProductIndex: false,
    metrics,
    qualityFlags: {
      noUsableResponses: !answered,
      insufficientAccuracy: accuracy.length < minObservations,
      insufficientSpeed: speed.length < minObservations,
      hasLoss: excluded + omissions > 0,
    },
  }
}
