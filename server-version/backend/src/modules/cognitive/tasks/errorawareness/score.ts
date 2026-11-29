import {
  awarenessSchema,
  checkedRows,
  minObservations,
  outcome,
  type AwarenessObservation,
  type ScoreInput,
} from '../../error-monitoring/schema'
export function score({ config, trials, randomSeed }: ScoreInput<AwarenessObservation>) {
  const rows = checkedRows('errorawareness', config, randomSeed, trials, awarenessSchema)
  let errors = 0,
    correct = 0,
    excluded = 0,
    omissions = 0,
    missing = 0,
    unsure = 0,
    ratedErrors = 0,
    ratedCorrect = 0,
    hits = 0,
    falseAlarms = 0
  for (const row of rows) {
    const state = outcome(row)
    if (state === 'excluded') {
      excluded++
      continue
    }
    if (state === 'omitted') {
      omissions++
      continue
    }
    const error = state === 'error'
    if (error) errors++
    else correct++
    const rating = row.rating
    if (
      !rating ||
      rating.interrupted ||
      rating.choice === null ||
      rating.startMs - (row.startMs + row.targetOffMs) > 250
    ) {
      missing++
      continue
    }
    if (rating.choice === 'unsure') unsure++
    // An explicit unsure is observed and never counts as an error endorsement.
    if (error) {
      ratedErrors++
      if (rating.choice === 'error') hits++
    } else {
      ratedCorrect++
      if (rating.choice === 'error') falseAlarms++
    }
  }
  const metrics = {
    answeredCount: errors + correct,
    errorCount: errors,
    correctCount: correct,
    excludedCount: excluded,
    omittedCount: omissions,
    missingJudgments: missing,
    unsureCount: unsure,
    ratedErrors,
    ratedCorrect,
    detectedErrors: hits,
    falseAlarms,
    detectionRate: ratedErrors >= minObservations ? hits / ratedErrors : null,
    falseAlarmRate: ratedCorrect >= minObservations ? falseAlarms / ratedCorrect : null,
  }
  return {
    score: 0,
    showProductIndex: false,
    metrics,
    qualityFlags: {
      noUsableResponses: !ratedErrors && !ratedCorrect,
      insufficientErrors: ratedErrors < minObservations,
      insufficientCorrect: ratedCorrect < minObservations,
      hasLoss: !!(excluded + omissions + missing),
    },
  }
}
