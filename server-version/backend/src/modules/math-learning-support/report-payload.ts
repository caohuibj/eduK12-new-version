import type { CompositeScaleUnitFactV1 } from '../assessment-runtime/composite-final.contract'
import { canonicalHash } from '../assessment-runtime/canonical'
import { decryptCompactField } from '../assessment-runtime/compact-field-codec'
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
  shortText?: string
  dimensionKey?: string
  sourceRefIndices: number[]
  metric?: MathSupportMetric
  observationDimension?: string
}
export type MathSupportSource = { finalId: string; toolIdentity: object; sourceHash: string }

export interface StoredMathSupportReport {
  episodeId?: string
  classContextId?: string
  selfRunId?: string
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
    context?: {
      form: 'A' | 'B'
      neutralReadAloud: boolean
      inputMode: 'SELF' | 'POINT_AND_RECORDER'
      modules: Array<{ title: string; state: 'COMPLETED' | 'NOT_COMPLETED' | 'NOT_ADMINISTERED' }>
    }
    discussion?: { text: string; prompt: string; sourceRefIndices: number[] }
    primaryActionIds: string[]
    cards: MathSupportCard[]
    sourceRefs: MathSupportSource[]
  }
}

export function readMathSupportPrivateReport(input: {
  target: { episodeId: string } | { classContextId: string } | { selfRunId: string }
  assignmentId: string
  audience: string
  final: { feedbackCipher: string | null; factsHash: string; completedAt: Date }
}) {
  const { target, assignmentId, audience, final } = input
  if (!final.feedbackCipher) return { status: 'PENDING' as const }
  const stored = decryptCompactField<StoredMathSupportReport>(final.feedbackCipher)
  const { bodyHash, ...body } = stored
  const targetMatches = 'episodeId' in target ? stored.episodeId === target.episodeId && !stored.classContextId && !stored.selfRunId
    : 'classContextId' in target ? stored.classContextId === target.classContextId && !stored.episodeId && !stored.selfRunId
      : stored.selfRunId === target.selfRunId && !stored.episodeId && !stored.classContextId
  if (!targetMatches || stored.assignmentId !== assignmentId || stored.factsHash !== final.factsHash
    || stored.report.audience !== audience || stored.report.revision !== 1 || stored.generatedAt !== final.completedAt.toISOString()
    || canonicalHash(body) !== bodyHash) throw new MathSupportEpisodeError(404, 'MATH_SUPPORT_REPORT_UNAVAILABLE')
  return { status: 'READY' as const, report: stored.report, generatedAt: stored.generatedAt }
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
