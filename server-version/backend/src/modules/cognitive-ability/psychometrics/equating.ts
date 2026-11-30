import { probability2pl, thetaGrid, validate2plItems, type TwoPlItem } from './irt'

interface LinkedAnchor {
  anchorId: string
  stimulusHash: string
  reference: TwoPlItem
  candidate: TwoPlItem
}

const prior = thetaGrid.map(theta => Math.exp(-0.5 * theta * theta))
const totalWeight = prior.reduce((total, weight) => total + weight, 0)
const digestPattern = /^[a-f0-9]{64}$/

/** Stocking–Lord test-characteristic-curve link. Matching anchor IDs, content
 * digests and response mode must come from frozen review materials.
 * The result is a candidate link and carries no activation authority. */
export function estimateStockingLordLink(input: {
  studyHash: string
  anchors: readonly LinkedAnchor[]
  referenceMode: 'choice' | 'constructed'
  candidateMode: 'choice' | 'constructed'
}) {
  const { anchors } = input
  if (!digestPattern.test(input.studyHash) || input.referenceMode !== input.candidateMode ||
    !['choice', 'constructed'].includes(input.referenceMode) || anchors.length < 3 ||
    new Set(anchors.map(anchor => anchor.anchorId)).size !== anchors.length ||
    anchors.some(anchor => !anchor.anchorId || !digestPattern.test(anchor.stimulusHash))) {
    throw new Error('INVALID_LINK_STUDY')
  }
  const reference = anchors.map(anchor => anchor.reference), candidate = anchors.map(anchor => anchor.candidate)
  if (new Set(reference.map(item => item.familyId)).size !== reference.length ||
    new Set(candidate.map(item => item.familyId)).size !== candidate.length) throw new Error('LINK_ANCHOR_FAMILY_REUSED')
  validate2plItems(reference)
  validate2plItems(candidate)

  const referenceCurve = thetaGrid.map(theta => reference.reduce((sum, item) => sum + probability2pl(item, theta), 0))
  const objective = (a: number, b: number) => {
    let squaredDiff = 0
    for (let index = 0; index < thetaGrid.length; index++) {
      const thetaCandidate = (thetaGrid[index] - b) / a
      const expected = candidate.reduce((sum, item) => sum + probability2pl(item, thetaCandidate), 0)
      squaredDiff += prior[index] * (referenceCurve[index] - expected) ** 2
    }
    return squaredDiff / totalWeight
  }

  // Search initially on a coarse grid, then use a deterministic local mesh
  // refinement. Results at the search boundary need a wider expert review.
  let best = { a: 1, b: 0, error: objective(1, 0) }
  function consider(a: number, b: number): void {
    if (a < 0.25 || a > 4 || Math.abs(b) > 4) return
    const error = objective(a, b)
    if (error < best.error) best = { a, b, error }
  }
  for (let a = 0.25; a <= 4; a += 0.25) {
    for (let b = -4; b <= 4; b += 0.5) consider(a, b)
  }
  for (let step = 0.125; step >= 0.0001; step /= 2) {
    const center = best
    for (const aOffset of [-step, 0, step]) {
      for (const bOffset of [-step, 0, step]) consider(center.a + aOffset, center.b + bOffset)
    }
  }
  return {
    schemaVersion: 1 as const,
    purpose: 'UNAPPROVED_EQUATING_CANDIDATE' as const,
    studyHash: input.studyHash,
    anchorCount: anchors.length,
    transform: { slope: best.a, intercept: best.b },
    tccRmse: Math.sqrt(best.error),
    beforeLinkRmse: Math.sqrt(objective(1, 0)),
    atSearchBoundary: best.a === 0.25 || best.a === 4 || Math.abs(best.b) === 4,
  }
}

export function describeParallelFormAgreement(pairs: readonly {
  subjectKey: string
  formA: number | null
  formB: number | null
}[]) {
  const subjects = new Set<string>()
  const complete = []
  for (const row of pairs) {
    if (!row.subjectKey || subjects.has(row.subjectKey) || [row.formA, row.formB].some(value => value !== null && !Number.isFinite(value))) {
      throw new Error('INVALID_FORM_AGREEMENT_DATA')
    }
    subjects.add(row.subjectKey)
    if (row.formA !== null && row.formB !== null) complete.push({ a: row.formA, b: row.formB })
  }
  const n = complete.length
  const meanA = n ? complete.reduce((sum, row) => sum + row.a, 0) / n : null
  const meanB = n ? complete.reduce((sum, row) => sum + row.b, 0) / n : null
  if (meanA === null || meanB === null) {
    return { n, excluded: pairs.length, correlation: null, meanDifference: null, blandAltman95: null, withinPersonSem: null }
  }
  const meanDifference = meanB - meanA
  let sumX = 0, sumY = 0, cross = 0, diffSquares = 0
  for (const { a, b } of complete) {
    sumX += (a - meanA) ** 2
    sumY += (b - meanB) ** 2
    cross += (a - meanA) * (b - meanB)
    diffSquares += (b - a - meanDifference) ** 2
  }
  const differenceSd = n > 1 ? Math.sqrt(diffSquares / (n - 1)) : null
  return {
    n, excluded: pairs.length - n,
    correlation: n > 2 && sumX > 0 && sumY > 0 ? cross / Math.sqrt(sumX * sumY) : null,
    meanDifference,
    blandAltman95: differenceSd === null ? null : { lower: meanDifference - 1.96 * differenceSd, upper: meanDifference + 1.96 * differenceSd },
    /** This SEM estimate assumes forms with equal error variance. */
    withinPersonSem: differenceSd === null ? null : differenceSd / Math.sqrt(2),
  }
}
