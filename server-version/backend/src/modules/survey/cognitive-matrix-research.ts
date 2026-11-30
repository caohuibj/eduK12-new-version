import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import { cognitiveAbilityVersionRefSchema, type FrozenCognitiveAbilityBinding } from '../cognitive-ability/contract/freeze'
import { scoreMatrixResponse } from '../cognitive-ability/matrix/runtime'
import { cognitiveAbilityTrialFactSchema, freezeCognitiveAbilityTaskFacts } from '../cognitive-ability/report/facts'
import type { ControlledMatrixTranscript } from '../cognitive-ability/runtime/matrix-checkpoint'
import { assertMatrixSessionBinding, type ControlledMatrixMaterial } from '../cognitive-ability/runtime/matrix-material'
import type { FrozenSurveyCognitive } from './cognitive.definition'
import { readSurveyControlledMatrixBinding } from './cognitive-matrix-control.definition'
import type { LoadedSurveyCognitiveResult } from './cognitive.results'
import type { ResearchFrozenUnit } from './publication.service'

const digest = z.string().regex(/^[0-9a-f]{64}$/)
const itemId = cognitiveAbilityTrialFactSchema.shape.itemId
const rightsSchema = z.object({
  schemaVersion: z.literal(1),
  rightsVersion: cognitiveAbilityVersionRefSchema,
  allowedItemIds: z.array(itemId).min(1).max(30),
  responseItemIds: z.array(itemId).max(30),
}).strict()
type SurveyMatrixResearchRights = z.infer<typeof rightsSchema>

const ordinalSchema = z.object({
  sequenceIndex: z.number().int().min(0).max(29),
  ordinal: z.number().int().min(1).max(6),
}).strict()
const ledgerSchema = z.object({
  schemaVersion: z.literal(1),
  bindingHash: digest,
  rightsHash: digest,
  trials: z.array(cognitiveAbilityTrialFactSchema).min(1).max(30),
  responseOrdinals: z.array(ordinalSchema).max(30),
}).strict()
export type SurveyMatrixResearchLedger = z.infer<typeof ledgerSchema>

function mismatch(): never {
  throw new Error('SURVEY_MATRIX_RESEARCH_EVIDENCE_MISMATCH')
}

/** The Survey publisher adds this field only after verifying the operator review. */
export function readSurveyMatrixResearchRights(unit: Pick<ResearchFrozenUnit, 'kind' | 'sourceProvenance'>,
  binding: FrozenCognitiveAbilityBinding): SurveyMatrixResearchRights | null {
  const source = unit.sourceProvenance?.cognitiveAbilityResearchExport
  if (source === undefined) return null
  const rights = rightsSchema.parse(source)
  const allowed = new Set(rights.allowedItemIds)
  if (unit.kind !== 'COGNITIVE' || binding.productId !== 'ENMR' || binding.taskId !== 'R01'
    || binding.entryType !== 'SURVEY' || canonicalHash(rights.rightsVersion) !== canonicalHash(binding.rightsVersion)
    || allowed.size !== rights.allowedItemIds.length
    || new Set(rights.responseItemIds).size !== rights.responseItemIds.length
    || rights.allowedItemIds.some(id => !binding.itemIds.includes(id))
    || rights.responseItemIds.some(id => !allowed.has(id))) return mismatch()
  return rights
}

export function readSurveyMatrixResearchLedger(value: unknown): SurveyMatrixResearchLedger {
  return ledgerSchema.parse(value)
}

const unscored = {
  SKIPPED: { itemStatus: 'SKIPPED', validityReason: 'PARTICIPANT_SKIPPED' },
  TECHNICAL_FAILURE: { itemStatus: 'INVALID_TECH', validityReason: 'DEVICE_INTERRUPTED' },
  WITHDRAWN: { itemStatus: 'WITHDRAWN', validityReason: 'PARTICIPANT_WITHDREW' },
  NOT_REACHED: { itemStatus: 'NOT_PRESENTED', validityReason: 'NOT_REACHED' },
} as const

/** Build once, as the native child result is sealed. No raw responses, option
 * identifiers, practice items, or material are carried in the research ledger. */
export function buildSurveyMatrixResearchLedger(input: {
  rights: SurveyMatrixResearchRights | null
  binding: FrozenCognitiveAbilityBinding
  material: ControlledMatrixMaterial
  transcript: ControlledMatrixTranscript
}): SurveyMatrixResearchLedger | undefined {
  const { rights, binding, material, transcript } = input
  if (!rights) return undefined
  assertMatrixSessionBinding('R01', material, binding)
  const { state } = transcript
  const formal = material.form.orderedItemIds
  if (transcript.bindingHash !== binding.bindingHash || state.formHash !== material.form.formHash
    || state.observations.some((entry, index) => entry.itemId !== formal[index])) return mismatch()
  const allowed = new Set(rights.allowedItemIds)
  const responseItems = new Set(rights.responseItemIds)
  const trials: SurveyMatrixResearchLedger['trials'] = []
  const responseOrdinals: SurveyMatrixResearchLedger['responseOrdinals'] = []
  let lastTime = 0
  for (const [sequenceIndex, itemId] of formal.entries()) {
    if (!allowed.has(itemId)) continue
    const item = material.items.get(itemId)
    if (!item || item.stage !== 'FORMAL' || item.mode !== 'choice') return mismatch()
    const record = state.observations[sequenceIndex]
    const presentedAtMonotonic = record?.presentedAtMs ?? null
    if (presentedAtMonotonic !== null) {
      if (presentedAtMonotonic < lastTime || presentedAtMonotonic > state.lastAt - state.startsAt) return mismatch()
      lastTime = presentedAtMonotonic
    }
    const common = {
      itemId, familyId: item.familyId, ruleFamily: item.ruleFamily, sequenceIndex, phase: 'formal' as const,
      stimulusHash: item.stimulusHash, presentedAtMonotonic, exposureMs: null, maxPoints: 1, qualityFlags: [],
    }
    if (record?.status === 'ANSWERED') {
      const options = material.form.optionsPermutation[itemId]
      if (!options || !('optionId' in record.answer)) return mismatch()
      const { correct } = scoreMatrixResponse(item, record.answer, options)
      trials.push({ ...common, responseMs: record.elapsedMs, itemStatus: 'VALID', validityReason: null, rawPoints: correct })
      if (responseItems.has(itemId)) {
        responseOrdinals.push({ sequenceIndex, ordinal: options.indexOf(record.answer.optionId) + 1 })
      }
    } else {
      trials.push({ ...common, ...unscored[record?.status ?? 'NOT_REACHED'], responseMs: null, rawPoints: null })
    }
  }
  if (trials.length !== allowed.size) return mismatch()
  return readSurveyMatrixResearchLedger({
    schemaVersion: 1, bindingHash: binding.bindingHash, rightsHash: canonicalHash(rights), trials, responseOrdinals,
  })
}

/** Copy the authorized immutable child facts into the existing Survey FINAL. */
export function projectSurveyMatrixResearchLedger(unit: ResearchFrozenUnit, frozen: FrozenSurveyCognitive,
  loaded: LoadedSurveyCognitiveResult) {
  const rawLedger = loaded.result.cognitiveAbilityResearch
  if (frozen.schemaVersion !== 2 || !frozen.controlledMatrixScope) {
    if (rawLedger !== undefined || unit.sourceProvenance?.cognitiveAbilityResearchExport !== undefined) return mismatch()
    return undefined
  }
  const binding = readSurveyControlledMatrixBinding(frozen.sessionSnapshot, frozen.artifact)
  const rights = readSurveyMatrixResearchRights(unit, binding)
  if (!rights && rawLedger === undefined) return undefined
  if (!rights || rawLedger === undefined || loaded.result.referenceMode !== 'none') return mismatch()
  const ledger = readSurveyMatrixResearchLedger(rawLedger)
  if (ledger.bindingHash !== binding.bindingHash || ledger.rightsHash !== canonicalHash(rights)) return mismatch()

  const allowed = new Set(rights.allowedItemIds)
  const responseItems = new Set(rights.responseItemIds)
  const ordered = binding.permutation.map((index, sequenceIndex) => ({ itemId: binding.itemIds[index], sequenceIndex }))
    .filter(trial => allowed.has(trial.itemId))
  if (ledger.trials.length !== ordered.length) return mismatch()
  const expectedOrdinals = new Map<number, number>()
  for (const [index, trial] of ledger.trials.entries()) {
    if (trial.itemId !== ordered[index].itemId || trial.sequenceIndex !== ordered[index].sequenceIndex) return mismatch()
    if (trial.itemStatus === 'VALID' && responseItems.has(trial.itemId)) {
      const options = binding.optionsPermutation.find(option => option.itemId === trial.itemId)
      if (!options) return mismatch()
      expectedOrdinals.set(trial.sequenceIndex, options.permutation.length)
    }
  }
  for (const { sequenceIndex, ordinal } of ledger.responseOrdinals) {
    const count = expectedOrdinals.get(sequenceIndex)
    if (!count || ordinal > count) return mismatch()
    expectedOrdinals.delete(sequenceIndex)
  }
  if (expectedOrdinals.size) return mismatch()
  return {
    schemaVersion: 1 as const,
    taskFacts: freezeCognitiveAbilityTaskFacts({
      attemptId: loaded.result.attemptId, taskId: 'R01', bindingHash: binding.bindingHash,
      sourceResultHash: loaded.reference.resultHash, metricDirection: 'higher', unit: 'correct_trials',
      activeDurationMs: null, sequenceMode: 'AUTHORIZED_SUBSET', trials: ledger.trials,
    }),
    responseOrdinals: ledger.responseOrdinals,
  }
}
