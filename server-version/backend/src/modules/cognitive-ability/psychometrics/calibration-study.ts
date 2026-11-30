import { canonicalHash } from '../../assessment-runtime/canonical'
import { probability2pl, thetaGrid, TwoPlPosterior, validate2plItems, type BinaryTrial, type TwoPlItem } from './irt'

type ItemIdentity = Pick<TwoPlItem, 'itemId' | 'familyId' | 'contentGroup'> & {
  optionIds?: readonly string[]
}
type StudyTrial = BinaryTrial & { optionId?: string | null }

export interface StudyAttempt {
  subjectId: string
  siteId: string
  formId: string
  trials: readonly StudyTrial[]
}

export interface CalibrationStudy {
  studyId: string
  bankVersion: string
  mode: 'choice' | 'constructed'
  items: readonly ItemIdentity[]
  attempts: readonly StudyAttempt[]
}

function validateStudy(study: CalibrationStudy) {
  if (!study.studyId || !study.bankVersion || !['choice', 'constructed'].includes(study.mode) || !study.attempts.length) {
    throw new Error('INVALID_CALIBRATION_STUDY')
  }
  const items = validate2plItems(study.items.map(item => ({ ...item, a: 1, b: 0 })))
  const options = new Map<string, ReadonlySet<string>>()
  for (const item of study.items) {
    if (!item.optionIds) continue
    if (study.mode !== 'choice' || item.optionIds.length < 2 ||
      item.optionIds.some(option => !option) || new Set(item.optionIds).size !== item.optionIds.length) {
      throw new Error('INVALID_CALIBRATION_OPTIONS')
    }
    options.set(item.itemId, new Set(item.optionIds))
  }
  const subjects = new Set<string>()
  const forms = new Map<string, string>()
  for (const attempt of study.attempts) {
    if (!attempt.subjectId || !attempt.siteId || !attempt.formId || subjects.has(attempt.subjectId)) {
      throw new Error('CALIBRATION_REQUIRES_DISTINCT_SUBJECTS')
    }
    subjects.add(attempt.subjectId)
    const asked = new Set<string>()
    for (const trial of attempt.trials) {
      if (!items.has(trial.itemId) || asked.has(trial.itemId) ||
        (trial.response !== 0 && trial.response !== 1 && trial.response !== null)) {
        throw new Error('INVALID_CALIBRATION_TRIAL')
      }
      const legalOptions = options.get(trial.itemId)
      if (trial.optionId != null && (study.mode !== 'choice' || trial.response === null || !trial.optionId ||
        (legalOptions && !legalOptions.has(trial.optionId)))) {
        throw new Error('INVALID_CALIBRATION_OPTION')
      }
      asked.add(trial.itemId)
    }
    if (!asked.size) throw new Error('EMPTY_CALIBRATION_FORM')
    const formIdentity = JSON.stringify([...asked].sort())
    const known = forms.get(attempt.formId)
    if (known !== undefined && known !== formIdentity) throw new Error('CALIBRATION_FORM_VERSION_MISMATCH')
    forms.set(attempt.formId, formIdentity)
  }
}

interface ItemDescriptives {
  administered: number
  answered: number
  correct: number
  options: Map<string, number>
  pairs: Array<[score: number, rest: number]>
}

function correlation(pairs: readonly [number, number][]): number | null {
  if (pairs.length < 3) return null
  const meanX = pairs.reduce((n, [x]) => n + x, 0) / pairs.length
  const meanY = pairs.reduce((n, [, y]) => n + y, 0) / pairs.length
  let numerator = 0, squareX = 0, squareY = 0
  for (const [x, y] of pairs) {
    numerator += (x - meanX) * (y - meanY)
    squareX += (x - meanX) ** 2
    squareY += (y - meanY) ** 2
  }
  return squareX && squareY ? numerator / Math.sqrt(squareX * squareY) : null
}

/** Form-specific rest totals avoid comparing raw totals from different item
 * sets. Null observations count as missing and never contribute a false zero. */
export function describeCtt(study: CalibrationStudy) {
  validateStudy(study)
  const forms = new Map<string, Map<string, ItemDescriptives>>()
  const optionIds = new Map(study.items.map(item => [item.itemId, item.optionIds]))
  for (const { formId, trials } of study.attempts) {
    let form = forms.get(formId)
    if (!form) {
      form = new Map()
      forms.set(formId, form)
    }
    const complete = trials.every(trial => trial.response !== null)
    const total = trials.reduce((sum, trial) => sum + (trial.response ?? 0), 0)
    for (const trial of trials) {
      let item = form.get(trial.itemId)
      if (!item) {
        item = {
          administered: 0, answered: 0, correct: 0,
          options: new Map(optionIds.get(trial.itemId)?.map(option => [option, 0])),
          pairs: [],
        }
        form.set(trial.itemId, item)
      }
      item.administered++
      if (trial.response === null) continue
      item.answered++
      item.correct += trial.response
      if (trial.optionId != null) item.options.set(trial.optionId, (item.options.get(trial.optionId) ?? 0) + 1)
      if (complete && trials.length > 1) item.pairs.push([trial.response, total - trial.response])
    }
  }
  return {
    schemaVersion: 1 as const,
    purpose: 'CTT_DESCRIPTIVE_REVIEW' as const,
    forms: Array.from(forms, ([formId, items]) => ({
      formId,
      items: Array.from(items, ([itemId, item]) => {
        const p = item.answered ? item.correct / item.answered : null
        const correctedItemTotal = correlation(item.pairs)
        const options = Array.from(item.options, ([id, count]) => ({
          id, count, rateOfAnswered: item.answered ? count / item.answered : null,
        }))
        return {
          itemId, administered: item.administered, answered: item.answered, correct: item.correct, p,
          missingRate: (item.administered - item.answered) / item.administered,
          correctedItemTotal, itemTotalN: item.pairs.length, options,
          flags: [
            ...(p !== null && (p < 0.05 || p > 0.95) ? ['EXTREME_DIFFICULTY'] : []),
            ...(correctedItemTotal !== null && correctedItemTotal < 0.20 ? ['LOW_ITEM_TOTAL'] : []),
            ...(options.some(option => option.rateOfAnswered !== null && option.rateOfAnswered < 0.05) ? ['LOW_OPTION_USE'] : []),
          ],
        }
      }),
    })),
  }
}

function splitCohorts(attempts: readonly StudyAttempt[], splitSeed: string) {
  if (!splitSeed) throw new Error('MISSING_SPLIT_SEED')
  const sites = [...new Set(attempts.map(attempt => attempt.siteId))]
    .map(id => ({ id, rank: canonicalHash([splitSeed, id]) }))
    .sort((left, right) => left.rank < right.rank ? -1 : 1)
  if (sites.length < 3) throw new Error('CALIBRATION_REQUIRES_THREE_INDEPENDENT_SITES')
  const calibrationN = Math.max(1, Math.floor(sites.length * 0.6))
  const tuneN = Math.max(1, Math.floor(sites.length * 0.2))
  const groups = new Map(sites.map(({ id }, rank) => [
    id, rank < calibrationN ? 'calibration' : rank < calibrationN + tuneN ? 'tune' : 'holdout',
  ] as const))
  return {
    calibration: attempts.filter(attempt => groups.get(attempt.siteId) === 'calibration'),
    tune: attempts.filter(attempt => groups.get(attempt.siteId) === 'tune'),
    holdout: attempts.filter(attempt => groups.get(attempt.siteId) === 'holdout'),
  }
}

const floor = 1e-12
const logistic = (logit: number) => Math.min(1 - floor, Math.max(floor, 1 / (1 + Math.exp(-logit))))
const bounded = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

interface ItemExpectation {
  successes: Float64Array
  exposures: Float64Array
}

function expectedItems(items: readonly TwoPlItem[], attempts: readonly StudyAttempt[]) {
  const expect = new Map(items.map(item => [item.itemId, {
    successes: new Float64Array(thetaGrid.length),
    exposures: new Float64Array(thetaGrid.length),
  }]))
  const byId = new Map(items.map(item => [item.itemId, item]))
  for (const attempt of attempts) {
    const observed = attempt.trials.filter(trial => trial.response !== null)
    const posterior = new TwoPlPosterior()
    for (const trial of observed) posterior.observe(byId.get(trial.itemId)!, trial.response)
    const weights = posterior.weights()
    for (const trial of observed) {
      const counts = expect.get(trial.itemId)!
      for (let index = 0; index < weights.length; index++) {
        counts.exposures[index] += weights[index]
        if (trial.response === 1) counts.successes[index] += weights[index]
      }
    }
  }
  return expect
}

function updateItem(item: TwoPlItem, counts: ItemExpectation, fitSlope: boolean): TwoPlItem {
  let slope = item.a
  let intercept = -item.a * item.b
  const logLikelihood = (offset: number, factor: number) => thetaGrid.reduce((total, theta, index) => {
    const p = logistic(offset + factor * theta)
    const successes = counts.successes[index], failures = counts.exposures[index] - successes
    return total + successes * Math.log(p) + failures * Math.log1p(-p)
  }, 0)
  for (let iteration = 0; iteration < 8; iteration++) {
    let scoreIntercept = 0, scoreSlope = 0, hIntercept = 0, hCross = 0, hSlope = 0
    for (let index = 0; index < thetaGrid.length; index++) {
      const theta = thetaGrid[index]
      const p = logistic(intercept + slope * theta)
      const residual = counts.successes[index] - p * counts.exposures[index]
      const weight = counts.exposures[index] * p * (1 - p)
      scoreIntercept += residual
      scoreSlope += residual * theta
      hIntercept += weight
      hCross += weight * theta
      hSlope += weight * theta * theta
    }
    const determinant = hIntercept * hSlope - hCross ** 2
    if (hIntercept <= floor || (fitSlope && determinant <= floor)) break
    const stepIntercept = fitSlope
      ? (hSlope * scoreIntercept - hCross * scoreSlope) / determinant
      : scoreIntercept / hIntercept
    const stepSlope = fitSlope ? (hIntercept * scoreSlope - hCross * scoreIntercept) / determinant : 0
    if (Math.max(Math.abs(stepIntercept), Math.abs(stepSlope)) < 1e-5) break

    const before = logLikelihood(intercept, slope)
    for (let stride = 1; stride >= 1 / 128; stride /= 2) {
      const nextSlope = bounded(slope + stride * stepSlope, 0.15, 4)
      const nextIntercept = bounded(intercept + stride * stepIntercept, -4 * nextSlope, 4 * nextSlope)
      if (logLikelihood(nextIntercept, nextSlope) + 1e-10 < before) continue
      slope = nextSlope
      intercept = nextIntercept
      break
    }
  }
  return { ...item, a: slope, b: intercept === 0 ? 0 : -intercept / slope }
}

const logSumExp = (values: readonly number[]) => {
  const max = Math.max(...values)
  return max + Math.log(values.reduce((total, value) => total + Math.exp(value - max), 0))
}
const logPrior = thetaGrid.map(theta => -(theta ** 2) / 2)
const logPriorTotal = logSumExp(logPrior)

function evaluate(items: readonly TwoPlItem[], attempts: readonly StudyAttempt[]) {
  const logProbabilities = new Map(items.map(item => [item.itemId, thetaGrid.map(theta => {
    const p = probability2pl(item, theta)
    return [Math.log1p(-p), Math.log(p)]
  })]))
  let logLikelihood = 0, answers = 0, subjects = 0
  for (const attempt of attempts) {
    const observed = attempt.trials.filter(trial => trial.response !== null)
    if (!observed.length) continue
    subjects++
    answers += observed.length
    const weighted = [...logPrior]
    for (const { itemId, response } of observed) {
      const logProb = logProbabilities.get(itemId)!
      for (let index = 0; index < weighted.length; index++) weighted[index] += logProb[index][response!]
    }
    logLikelihood += logSumExp(weighted) - logPriorTotal
  }
  return { subjects, answers, marginalLogLikelihood: subjects ? logLikelihood : null }
}

function supportByItem(attempts: readonly StudyAttempt[]) {
  const totals = new Map<string, { correct: number; valid: number }>()
  for (const attempt of attempts) {
    for (const trial of attempt.trials) {
      if (trial.response === null) continue
      const count = totals.get(trial.itemId) ?? { correct: 0, valid: 0 }
      count.valid++
      count.correct += trial.response
      totals.set(trial.itemId, count)
    }
  }
  return totals
}

/** Offline marginal maximum likelihood candidate, using EM over the N(0,1)
 * grid. A bounded fit and synthetic smoke test are never an approval. */
export function fitCalibrationCandidate(input: {
  study: CalibrationStudy
  calibrationVersion: string
  splitSeed: string
  model: '2PL' | 'RASCH'
  maxIterations?: number
}) {
  const { study, model, calibrationVersion } = input
  const maxIterations = input.maxIterations ?? 60
  validateStudy(study)
  if (!calibrationVersion || !['2PL', 'RASCH'].includes(model) || (model === 'RASCH' && study.mode !== 'constructed') ||
    !Number.isSafeInteger(maxIterations) || maxIterations < 1 || maxIterations > 200) {
    throw new Error('INVALID_CALIBRATION_FIT_OPTIONS')
  }

  const cohorts = splitCohorts(study.attempts, input.splitSeed)
  const trainSupport = supportByItem(cohorts.calibration)
  const tuneSupport = supportByItem(cohorts.tune)
  const heldOutSupport = supportByItem(cohorts.holdout)
  const minimum = 20
  let items = study.items.map(({ itemId, familyId, contentGroup }) => {
    const count = trainSupport.get(itemId)
    if (!count || count.valid < minimum || count.correct === 0 || count.correct === count.valid) {
      throw new Error('INSUFFICIENT_CALIBRATION_SUPPORT')
    }
    return { itemId, familyId, contentGroup, a: 1, b: bounded(Math.log((count.valid - count.correct) / count.correct), -4, 4) }
  })
  let converged = false
  let iterations = 0
  for (; iterations < maxIterations && !converged; iterations++) {
    const expectation = expectedItems(items, cohorts.calibration)
    const next = items.map(item => updateItem(item, expectation.get(item.itemId)!, model === '2PL'))
    converged = next.every((item, index) => Math.max(Math.abs(item.a - items[index].a), Math.abs(item.b - items[index].b)) < 1e-4)
    items = next
  }

  return {
    schemaVersion: 1 as const,
    purpose: 'UNAPPROVED_CALIBRATION_CANDIDATE' as const,
    studyId: study.studyId,
    bankVersion: study.bankVersion,
    mode: study.mode,
    calibrationVersion,
    model,
    iterations,
    converged,
    items,
    cohorts: Object.fromEntries(Object.entries(cohorts).map(([name, attempts]) => [name, {
      sites: new Set(attempts.map(attempt => attempt.siteId)).size,
      assignedSubjects: attempts.length,
      ...evaluate(items, attempts),
    }])),
    itemSupport: items.map(item => {
      const calibrationResponses = trainSupport.get(item.itemId)?.valid ?? 0
      const tuningResponses = tuneSupport.get(item.itemId)?.valid ?? 0
      const heldOutResponses = heldOutSupport.get(item.itemId)?.valid ?? 0
      const validResponses = calibrationResponses + tuningResponses + heldOutResponses
      return {
        itemId: item.itemId, validResponses, calibrationResponses, tuningResponses, heldOutResponses,
        meets250Target: validResponses >= 250,
        meets500Target: validResponses >= 500,
        atParameterBound: item.a <= 0.15 || item.a >= 4 || Math.abs(item.b) >= 4,
      }
    }),
  }
}
