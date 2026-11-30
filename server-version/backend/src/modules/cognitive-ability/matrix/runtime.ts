import { z } from 'zod'
import {
  matrixCellHash, matrixConstructionTools, matrixGridHash, maxMatrixComponents,
  MatrixMaterialError, normalizeMatrixCell, renderMatrixCell, scoreMatrixConstruction, type MatrixCell,
} from './geometry'
import { archivedMatrixSolverVersions } from './solver'
import type { MatrixCandidate, MatrixRuleFamily } from './generator'

const itemIdSchema = z.string().min(1).max(96)
const optionIdSchema = z.string().min(1).max(64)
const choiceResponse = z.object({ itemId: itemIdSchema, optionId: optionIdSchema }).strict()
const constructionResponse = z.object({ itemId: itemIdSchema, finalComponents: z.array(z.unknown()).max(maxMatrixComponents) }).strict()

function frozenOptions(item: Extract<MatrixCandidate, { mode: 'choice' }>, optionIds: readonly string[]) {
  const lookup = new Map(item.options.map(option => [option.optionId, option]))
  if (optionIds.length < 3 || optionIds.length > 6 || new Set(optionIds).size !== optionIds.length
    || !optionIds.includes(item.key) || optionIds.some(id => !lookup.has(id))) {
    throw new MatrixMaterialError('INVALID_MATERIAL')
  }
  return optionIds.map(id => lookup.get(id)!)
}

/** Validate bounded geometry and a recorded completion when loading an exact archive.
 * This only reads frozen item fields. It never generates or solves a bank.
 */
export function validateMatrixCandidateGeometry(item: MatrixCandidate): MatrixCell {
  const invalid = () => new MatrixMaterialError('INVALID_MATERIAL')
  if ((item.gridSize !== 2 && item.gridSize !== 3) || !Array.isArray(item.grid)
    || item.grid.length !== item.gridSize ** 2 || item.grid.filter(cell => cell === null).length !== 1
    || matrixGridHash(item.grid) !== item.stimulusHash || item.validationTrace?.solutionCount !== 1
    || !archivedMatrixSolverVersions.includes(item.validationTrace.solverVersion) || !Array.isArray(item.optionIds)) throw invalid()

  let target: MatrixCell
  if (item.mode === 'choice') {
    if (!Array.isArray(item.options) || item.options.length !== item.optionIds.length
      || new Set(item.options.map(option => option.optionId)).size !== item.options.length) throw invalid()
    const ordered = frozenOptions(item, item.optionIds)
    if (new Set(ordered.map(option => matrixCellHash(option.cell))).size !== ordered.length) throw invalid()
    const correct = ordered.find(option => option.optionId === item.key)
    if (!correct) throw invalid()
    target = normalizeMatrixCell(correct.cell)
  } else {
    if (item.mode !== 'construction' || item.optionIds.length || item.key !== null) throw invalid()
    target = normalizeMatrixCell(item.target)
  }
  if (!target.length || matrixCellHash(target) !== item.validationTrace.completionHash) throw invalid()
  return target
}

/** Project the current item only. Rendered alternatives follow its frozen form order. */
export function projectMatrixItem(item: MatrixCandidate, optionIds: readonly string[] = item.optionIds) {
  const common = {
    itemId: item.itemId,
    gridSize: item.gridSize,
    stage: item.stage,
    cells: item.grid.map(cell => cell === null ? null : renderMatrixCell(cell)),
  }
  if (item.mode === 'construction') {
    if (optionIds.length) throw new MatrixMaterialError('INVALID_MATERIAL')
    return { ...common, mode: item.mode, tools: matrixConstructionTools }
  }
  const options = frozenOptions(item, optionIds).map(option => ({
    optionId: option.optionId,
    ...renderMatrixCell(option.cell),
  }))
  return { ...common, mode: item.mode, options }
}

export type MatrixParticipantItem = ReturnType<typeof projectMatrixItem>

/** Score only against the server-retained key and the frozen order presented to the participant. */
export function scoreMatrixResponse(item: MatrixCandidate, raw: unknown, optionIds: readonly string[] = item.optionIds) {
  if (item.mode === 'construction') {
    const response = constructionResponse.safeParse(raw)
    if (optionIds.length) throw new MatrixMaterialError('INVALID_MATERIAL')
    if (!response.success || response.data.itemId !== item.itemId) throw new MatrixMaterialError('INVALID_RESPONSE')
    return { mode: item.mode, ...scoreMatrixConstruction(item.target, response.data.finalComponents) }
  }
  const frozen = frozenOptions(item, optionIds)
  const response = choiceResponse.safeParse(raw)
  if (!response.success || response.data.itemId !== item.itemId
    || !frozen.some(option => option.optionId === response.data.optionId)) {
    throw new MatrixMaterialError('INVALID_RESPONSE')
  }
  return { mode: item.mode, correct: response.data.optionId === item.key ? 1 as const : 0 as const }
}

export type MatrixQualityFlag = 'FOCUS_LOSS_AFFECTED_EXPOSURE' | 'REPEATED_OR_TAMPERED' | 'PRACTICE_INCOMPLETE'
export type MatrixPilotObservation = {
  itemId: string
  status: 'ANSWERED'
  correct: 0 | 1
  elapsedMs: number | null
} | {
  itemId: string
  status: 'SKIPPED' | 'TECHNICAL_FAILURE' | 'WITHDRAWN'
}

const median = (ordered: number[]) => quantile(ordered, 0.5)
function quantile(ordered: number[], fraction: number): number | null {
  if (!ordered.length) return null
  const rank = fraction * (ordered.length - 1)
  const low = Math.floor(rank)
  return ordered[low] + (ordered[Math.ceil(rank)] - ordered[low]) * (rank - low)
}

/** Generate a descriptive pilot result and a separate research rule-family projection. */
export function summarizeMatrixPilot(
  formal: readonly Pick<MatrixCandidate, 'itemId' | 'familyId' | 'ruleFamily' | 'stage'>[],
  observations: readonly MatrixPilotObservation[],
  qualityFlags: readonly MatrixQualityFlag[],
) {
  const items = new Map(formal.map(item => [item.itemId, item]))
  if (!formal.length || items.size !== formal.length
    || new Set(formal.map(item => item.familyId)).size !== formal.length || formal.some(item => item.stage !== 'FORMAL')) {
    throw new MatrixMaterialError('INVALID_MATERIAL')
  }
  const observed = new Set<string>()
  const times: number[] = []
  const ruleCounts = new Map<MatrixRuleFamily, { valid: number; correct: number }>()
  let correct = 0
  let valid = 0
  let skipped = 0
  let technicalFailure = 0
  let withdrawn = 0
  for (const observation of observations) {
    const item = items.get(observation.itemId)
    if (!item || observed.has(item.itemId)) throw new MatrixMaterialError('INVALID_RESPONSE')
    observed.add(item.itemId)
    if (observation.status === 'SKIPPED') skipped++
    else if (observation.status === 'TECHNICAL_FAILURE') technicalFailure++
    else if (observation.status === 'WITHDRAWN') withdrawn++
    else if (observation.status === 'ANSWERED') {
      if ((observation.elapsedMs !== null && (!Number.isSafeInteger(observation.elapsedMs) || observation.elapsedMs < 0))
        || (observation.correct !== 0 && observation.correct !== 1)) throw new MatrixMaterialError('INVALID_RESPONSE')
      if (observation.elapsedMs !== null) times.push(observation.elapsedMs)
      valid++
      correct += observation.correct
      const counts = ruleCounts.get(item.ruleFamily) ?? { valid: 0, correct: 0 }
      counts.valid++
      counts.correct += observation.correct
      ruleCounts.set(item.ruleFamily, counts)
    } else throw new MatrixMaterialError('INVALID_RESPONSE')
  }
  times.sort((a, b) => a - b)
  return {
    participant: {
      total: formal.length,
      presented: observations.length,
      answered: valid,
      valid,
      correct,
      skipped,
      notPresented: formal.length - observations.length,
      technicalFailure,
      withdrawn,
      accuracy: valid ? correct / valid : null,
      medianRtMs: median(times),
      lowerQuartileRtMs: quantile(times, 0.25),
      upperQuartileRtMs: quantile(times, 0.75),
      scopeNotice: '图形推理只代表本任务表现，不等同全面智力。',
    },
    research: {
      qualityFlags: [...new Set(qualityFlags)],
      meetsValidResponseThreshold: valid / formal.length >= 0.8 && qualityFlags.length === 0,
      byRuleFamily: Object.fromEntries([...ruleCounts].filter(([, counts]) => counts.valid >= 6)),
    },
  }
}
