import type { ScoringTrial } from '../cognitive.types'
import { type FieldKey } from './protocol'
import { validated, type Answer, type Config, type Observation } from './record'
type Metrics = Record<string, number | null>
const divide = (n: number, d: number) => (d ? n / d : null)
const mean = (a: number[]) =>
  divide(
    a.reduce((s, v) => s + v, 0),
    a.length,
  )
const count = (a: Answer[], f: (x: Answer) => boolean) => a.filter(f).length
function grating(a: Answer[]): Metrics {
  const bands = ['0.75', '1.25', '2.00'].map((g) => a.filter((x) => x.item.group === g))
  const rates = bands.map((b) =>
    divide(
      count(b, (x) => x.values[0] === x.item.answer),
      b.length,
    ),
  )
  let lowerMm: number | null = null,
    upperMm: number | null = null
  if (
    bands.every((b) => b.length >= 8 && count(b, (x) => x.item.answer === '沿指长') * 2 === b.length) &&
    rates.every((r) => r !== null)
  ) {
    const pass = rates.map((r) => r! >= 0.75),
      index = pass.indexOf(true)
    if (index >= 0 && pass.slice(index).every(Boolean)) {
      upperMm = [0.75, 1.25, 2][index]
      lowerMm = index ? [0.75, 1.25, 2][index - 1] : null
    }
    if (index < 0) lowerMm = 2
  }
  return {
    thinAccuracy: rates[0],
    middleAccuracy: rates[1],
    wideAccuracy: rates[2],
    thinN: bands[0].length,
    middleN: bands[1].length,
    wideN: bands[2].length,
    lowerMm,
    upperMm,
  }
}
function senses(a: Answer[]): Metrics {
  const rate = (g: string) => {
    const b = a.filter((x) => x.item.group === g)
    return divide(
      count(b, (x) => x.values[0] === x.item.answer),
      b.length,
    )
  }
  return {
    odorAccuracy: rate('气味'),
    tasteAccuracy: rate('味质'),
    odorN: count(a, (x) => x.item.group === '气味'),
    tasteN: count(a, (x) => x.item.group === '味质'),
  }
}
function gestures(a: Answer[]): Metrics {
  const groups = ['有意义', '无意义'].map((g) => {
    let n = 0,
      ok = 0
    for (const x of a.filter((y) => y.item.group === g))
      for (let i = 0; i < 3; i++)
        if (x.values[i] === x.values[i + 3]) {
          n++
          if (x.values[i] === '符合') ok++
        }
    return { n, rate: divide(ok, n) }
  })
  const agree = groups[0].n + groups[1].n
  return {
    meaningfulAccuracy: groups[0].rate,
    novelAccuracy: groups[1].rate,
    meaningfulN: groups[0].n,
    novelN: groups[1].n,
    agreement: divide(agree, a.length * 3),
    disputed: a.length * 3 - agree,
  }
}
function grip(a: Answer[]): Metrics {
  const result = (g: string) => {
    const b = a.filter((x) => x.item.group === g)
    return {
      n: b.length,
      rate: divide(
        count(b, (x) => x.values[0] === x.item.answer),
        b.length,
      ),
    }
  }
  const red = result('红'),
    blue = result('蓝')
  return {
    redPlanRate: red.rate,
    bluePlanRate: blue.rate,
    redN: red.n,
    blueN: blue.n,
    regrips: count(a, (x) => x.values[1] === '是'),
    insertions: count(a, (x) => x.values[2] === '成功'),
  }
}
function peg(a: Answer[]): Metrics {
  const hand = (g: string) => a.filter((x) => x.item.group === g).map((x) => Number(x.values[0]) / 100)
  const l = hand('左'),
    r = hand('右')
  return {
    leftSeconds: mean(l),
    rightSeconds: mean(r),
    leftN: l.length,
    rightN: r.length,
    drops: a.reduce((n, x) => n + Number(x.values[1]), 0),
  }
}
function orientationScores(a: Answer[], withDate: boolean): Metrics {
  const scores = a.map((x) => x.values[x.values.length - 1]),
    general = scores.filter((x) => x === '一般线索后正确').length,
    choice = scores.filter((x) => x === '给出选项后正确').length
  const metrics: Metrics = {
    independent: scores.filter((x) => x === '独立正确').length,
    cued: general + choice,
    generalCue: general,
    choiceCue: choice,
  }
  const rank = (x: Answer | undefined) =>
    x
      ? ['独立正确', '一般线索后正确', '给出选项后正确', '仍未正确或未作答'].indexOf(
          x.values[x.values.length - 1],
        )
      : null
  metrics.firstCueLevel = rank(a.find((x) => x.item.id === (withDate ? 'date' : 'ref0')))
  metrics.secondCueLevel = rank(a.find((x) => x.item.id === (withDate ? 'weekday' : 'ref1')))
  if (withDate) {
    const d = a.find((x) => x.item.id === 'date')
    metrics.dateErrorDays =
      !d || d.values[0] === '不知道'
        ? null
        : Math.abs(Date.parse(d.values[0] + 'T00:00:00Z') - Date.parse(d.reference + 'T00:00:00Z')) / 86400000
  }
  return metrics
}
function edges(h: number[]) {
  const result = new Set<string>()
  h.forEach((n, i) => {
    for (let z = 1; z <= n; z++) {
      if (z < n) result.add(i + '/' + z + '/up')
      if (i % 3 < 2 && h[i + 1] >= z) result.add(i + '/' + z + '/right')
      if (i < 6 && h[i + 3] >= z) result.add(i + '/' + z + '/near')
    }
  })
  return result
}
function construction(a: Answer[]): Metrics {
  let matches = 0,
    targets = 0,
    common = 0,
    union = 0,
    exact = 0,
    extra = 0,
    missing = 0
  for (const x of a) {
    const model = x.item.model!,
      copy = x.values.map(Number)
    model.forEach((n, i) => {
      if (n) {
        targets++
        if (n === copy[i]) matches++
      }
      extra += Math.max(0, copy[i] - n)
      missing += Math.max(0, n - copy[i])
    })
    const left = edges(model),
      right = edges(copy)
    common += [...left].filter((v) => right.has(v)).length
    union += new Set([...left, ...right]).size
    if (model.every((v, i) => copy[i] === v)) exact++
  }
  return {
    positionRate: divide(matches, targets),
    relationRate: divide(common, union),
    exactModels: exact,
    extraCubes: extra,
    missingCubes: missing,
  }
}
const scorers: Record<FieldKey, (a: Answer[]) => Metrics> = {
  gratingorientation: grating,
  smelltasteid: senses,
  gestureimitation: gestures,
  endstategrip: grip,
  nineholepeg: peg,
  timeorientation: (a) => orientationScores(a, true),
  placeorientation: (a) => orientationScores(a, false),
  personorientation: (a) => orientationScores(a, false),
  modelconstruction: construction,
}
export function fieldScore(
  key: FieldKey,
  { config, randomSeed, trials }: { config: Config; randomSeed?: string; trials: ScoringTrial<Observation>[] },
) {
  const { answers, missed, interrupted } = validated(key, config, randomSeed, trials)
  const measured = scorers[key](answers)
  return {
    score: 0,
    showProductIndex: false,
    metrics: { ...measured, validItems: answers.length, unavailable: missed, interrupted },
    qualityFlags: {
      noValid: answers.length === 0,
      excluded: missed + interrupted > 0 || Number(measured.disputed ?? 0) > 0,
    },
  }
}
