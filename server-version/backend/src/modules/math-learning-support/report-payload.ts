import type { CompositeScaleUnitFactV1 } from '../assessment-runtime/composite-final.contract'
import { MathSupportEpisodeError } from './episode.service'
import type { MathScaleDimension } from './scale-responses'

export type MathSupportMetric = {
  value: number | null
  unit: string
  validN: number
  plannedN: number
  quality: 'complete' | 'limited' | 'unavailable'
}

export type MathSupportCard = {
  type: 'task' | 'self' | 'observer' | 'scope' | 'source_status' | 'action'
  text: string
  sourceRefIndices: number[]
  metric?: MathSupportMetric
}
export type MathSupportSource = { finalId: string; toolIdentity: object; sourceHash: string }

export interface StoredMathSupportReport {
  episodeId: string
  assignmentId: string
  factsHash: string
  generatedAt: string
  ruleVersion: string
  bodyHash: string
  report: {
    reportKey: string
    reportVersion: string
    revision: number
    audience: string
    title: string
    primaryActionIds: string[]
    cards: MathSupportCard[]
    sourceRefs: MathSupportSource[]
  }
}

export function readMathSupportDimensions(dimensions: readonly MathScaleDimension[], fact: CompositeScaleUnitFactV1) {
  const invalid = () => new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
  if (fact.scores.length !== dimensions.length) throw invalid()
  return fact.scores.map(([value, status, , indices], i) => {
    const dimension = dimensions[i]
    const plannedN = dimension.items.length
    const validN = indices?.length ?? plannedN
    if (validN > plannedN || (status === 'not_calculable') !== (value === null)
      || (value === null) !== (validN < dimension.minimum) || (value !== null && (value < 0 || value > 3))) throw invalid()
    const metric: MathSupportMetric = { value, unit: '0–3', validN, plannedN,
      quality: value === null ? 'unavailable' : validN < plannedN ? 'limited' : 'complete' }
    return { dimension, metric }
  })
}
