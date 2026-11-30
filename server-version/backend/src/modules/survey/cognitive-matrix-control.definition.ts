import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import type { CognitiveProfileArtifact } from '../assessment-authorization/cognitive-profile-artifact'
import type { SessionConfigSnapshot } from '../cognitive/v2/types'
import { parseFrozenCognitiveAbilityBinding } from '../cognitive-ability/contract/freeze'
import { assertMatrixSessionBinding, loadControlledMatrixMaterial, resolveControlledMatrixTask } from '../cognitive-ability/runtime/matrix-material'
import type { ResearchFrozenPublication } from './publication.service'


const digest = z.string().regex(/^[a-f0-9]{64}$/)
const key = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/)

export const surveyControlledMatrixScopeSchema = z.object({
  schemaVersion: z.literal(1),
  projectId: z.string().guid(),
  waveId: z.string().guid(),
  consentVersion: z.string().min(1).max(200),
  grantHash: digest,
  reviewedReleaseHash: digest,
  ageQuestion: z.object({ instrumentKey: key, answerKey: key, optionKey: key }).strict(),
}).strict()
export type SurveyControlledMatrixScope = z.infer<typeof surveyControlledMatrixScopeSchema>

export function includesSurveyControlledMatrix(units: ResearchFrozenPublication['units'], slotKey?: string) {
  return units.some(unit => {
    if (unit.kind !== 'COGNITIVE' || (slotKey !== undefined && unit.instrumentKey !== slotKey)) return false
    const frozen = unit.compiledDefinition as { schemaVersion?: unknown; controlledMatrixScope?: unknown } | null
    return frozen?.schemaVersion === 2 && Boolean(frozen.controlledMatrixScope)
  })
}

/** Controlled scorers accept server transcripts and never join the legacy raw
 * recipient transport, including configurations selected by direct API callers. */
export function requiresSurveyControlledCognitiveTransport(testType: string) {
  return /^(?:ecab|enmr)_/.test(testType)
}

/** Called after the host has verified an approved profile, with an explicit
 * frozen release supplied by the server-side Survey publisher. */
export function readSurveyControlledMatrixBinding(snapshot: SessionConfigSnapshot, artifact: CognitiveProfileArtifact) {
  const binding = parseFrozenCognitiveAbilityBinding(snapshot.cognitiveAbilityBinding)
  if (!binding || resolveControlledMatrixTask(snapshot.testType, snapshot.engineVersion, snapshot.scoringVersion) !== 'R01'
    || binding.productId !== 'ENMR' || binding.taskId !== 'R01' || binding.entryType !== 'SURVEY'
    || !['A5', 'A6', 'A7'].includes(binding.ageBand) || binding.assessorMode !== 'SELF'
    || binding.deviceMode !== 'DESKTOP' || binding.ageMonths !== null
    || binding.assignedConfigIdentity.profile !== 'research' || artifact.identity.profile !== 'research'
    || binding.assignedConfigIdentity.configId !== artifact.identity.configId
    || binding.reportVersion.sha256 !== artifact.identity.reportHash
    || binding.calibrationVersion || binding.compositeVersion || binding.normVersion
    || artifact.execution?.referenceDefinitions.length !== 0
    || artifact.execution?.compiledRuntime.referenceBindingDefinition.selections.length !== 0) {
    throw new Error('SURVEY_CONTROLLED_MATRIX_BINDING_INVALID')
  }
  return binding
}

export function assertSurveyControlledMatrixMaterial(snapshot: SessionConfigSnapshot, artifact: CognitiveProfileArtifact) {
  const binding = readSurveyControlledMatrixBinding(snapshot, artifact)
  assertMatrixSessionBinding('R01', loadControlledMatrixMaterial('R01', snapshot.config), binding)
  return binding
}

export async function assertSurveyControlledMatrixScope(input: {
  scope: SurveyControlledMatrixScope
  projectId: string
  waveId: string
  consentVersion: string | number
  locked: Record<string, unknown>
  snapshot: ResearchFrozenPublication
}) {
  const { scope, projectId, waveId, locked, snapshot } = input
  if (scope.projectId !== projectId || scope.waveId !== waveId || scope.consentVersion !== String(input.consentVersion)) {
    throw new Error('SURVEY_CONTROLLED_MATRIX_SCOPE_MISMATCH')
  }
  const { instrumentKey, answerKey, optionKey } = scope.ageQuestion
  const unit = snapshot.units.find(unit => unit.instrumentKey === instrumentKey && unit.kind === 'FORM')
  if (!unit || !Object.prototype.hasOwnProperty.call(locked, instrumentKey)) throw new Error('SURVEY_CONTROLLED_MATRIX_AGE_REQUIRED')
  const { validateSurveyUnitAnswers } = await import('./final.compute')
  const { rawAnswers } = validateSurveyUnitAnswers(unit, locked[instrumentKey])
  if (!Object.prototype.hasOwnProperty.call(rawAnswers, answerKey) || canonicalHash(rawAnswers[answerKey]) !== canonicalHash(optionKey)) {
    throw new Error('SURVEY_CONTROLLED_MATRIX_AGE_REQUIRED')
  }
}
