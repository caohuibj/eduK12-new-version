export type ConfidencePair = { probability: number; outcome: number }

export function confidenceFacts(pairs: readonly ConfidencePair[]) {
  let squaredError = 0, bias = 0, correctConfidence = 0, incorrectConfidence = 0, correctCount = 0
  let highConfidenceErrorCount = 0
  for (const { probability, outcome } of pairs) {
    if (![0.25, 0.50, 0.75, 0.95].includes(probability) || (outcome !== 0 && outcome !== 1)) {
      throw new Error('INVALID_CONFIDENCE_PAIR')
    }
    squaredError += (probability - outcome) ** 2
    bias += probability - outcome
    if (outcome === 1) {
      correctConfidence += probability
      correctCount++
    } else {
      incorrectConfidence += probability
      if (probability === 0.95) highConfidenceErrorCount++
    }
  }
  const n = pairs.length
  const incorrectCount = n - correctCount
  const brierDisplayable = n >= 8
  const discriminationDisplayable = brierDisplayable && correctCount >= 2 && incorrectCount >= 2
  return { pairedCount: n, correctCount, incorrectCount, highConfidenceErrorCount,
    confidenceMean: n ? (correctConfidence + incorrectConfidence) / n : null,
    accuracy: n ? correctCount / n : null, brier: n ? squaredError / n : null, signedBias: n ? bias / n : null,
    discrimination: discriminationDisplayable ? correctConfidence / correctCount - incorrectConfidence / incorrectCount : null,
    brierDisplayable, discriminationDisplayable }
}
