import { createHmac, randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import type { Request } from 'express'
import { z } from 'zod'
import { prisma } from '../../../config/database'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { decryptUnifiedRuntimePayload } from '../../assessment-runtime/security'
import { assertRecentSurveyMfa } from '../../survey/analytics.export.service'
import { SurveyAnalyticsError } from '../../survey/analytics.read'
import { projectSurveyMatrixResearchLedger, readSurveyMatrixResearchRights } from '../../survey/cognitive-matrix-research'
import { parseFrozenSurveyCognitive, type FrozenSurveyCognitive } from '../../survey/cognitive.definition'
import { loadSurveyCognitiveResults, type LoadedSurveyCognitiveResult } from '../../survey/cognitive.results'
import type { FrozenUnitResult, SurveyComputedFinal } from '../../survey/final.compute'
import type { ResearchFrozenPublication, ResearchFrozenUnit } from '../../survey/publication.service'
import { parseFrozenCognitiveAbilityBinding } from '../contract/freeze'
import { readCognitiveAbilityTaskFacts } from './facts'
import { exportCognitiveAbilityResearchPage, ResearchExportOffsetError, type CognitiveAbilityExportEvidence } from './research-export'

type SurveyResearchInput = { projectId: string; waveId: string; finalId: string; offset?: number }
type CandidateFinal = {
  attemptId: string
  participantId: string | null
  publicationId: string
  definitionDigest: string
  publicationDigest: string
  compiledSnapshot: unknown
  resultsHash: string
  resultsCipher: string
  consentVersion: number
}

function hidden(): never {
  throw new SurveyAnalyticsError(404, '当前研究测评数据不可用')
}

const evidenceSchema = z.object({
  schemaVersion: z.literal(1),
  taskFacts: z.unknown(),
  responseOrdinals: z.array(z.object({ sequenceIndex: z.number().int().nonnegative(),
    ordinal: z.number().int().min(1).max(32) }).strict()).max(1000),
}).strict()

type PreparedAbilitySlot = {
  frozen: ResearchFrozenUnit
  unit: FrozenUnitResult
  binding: NonNullable<ReturnType<typeof parseFrozenCognitiveAbilityBinding>>
  rights: NonNullable<ReturnType<typeof readSurveyMatrixResearchRights>>
  definition: FrozenSurveyCognitive
}

function prepareSlots(snapshot: ResearchFrozenPublication, result: SurveyComputedFinal, row: CandidateFinal): PreparedAbilitySlot[] {
  if (!Array.isArray(snapshot.units) || !Array.isArray(result.units) || snapshot.units.length !== result.units.length
    || result.units.length > 256) return hidden()
  return snapshot.units.flatMap((frozen, index) => {
    const unit = result.units[index]
    if (!unit || unit.instrumentKey !== frozen.instrumentKey || unit.kind !== frozen.kind
      || unit.sourceDigest !== frozen.sourceDigest || unit.scoringDigest !== frozen.scoringDigest) return hidden()
    if (frozen.kind !== 'COGNITIVE' || unit.notExecuted) return []
    if (!frozen.sourceProvenance?.cognitiveAbilityResearchExport) return []
    const definition = parseFrozenSurveyCognitive(frozen.compiledDefinition)
    const binding = parseFrozenCognitiveAbilityBinding(definition.sessionSnapshot.cognitiveAbilityBinding)
    if (!binding) return hidden()
    const rights = readSurveyMatrixResearchRights(frozen, binding)
    const ref = unit.childReference
    if (!rights || binding.entryType !== 'SURVEY' || binding.assessorMode !== 'SELF' || binding.assignedConfigIdentity.profile !== 'research'
      || binding.consentVersion !== String(row.consentVersion)
      || !ref || frozen.scoringDigest !== definition.measurementDigest || ref.measurementDigest !== definition.measurementDigest
      || ref.slotKey !== frozen.instrumentKey || definition.sessionSnapshot.protocolSignature !== binding.protocolVersion.sha256) return hidden()
    return [{ frozen, unit, binding, rights, definition }]
  })
}

function projectVerifiedChild(
  projectId: string, parent: CandidateFinal, slot: PreparedAbilitySlot, child: LoadedSurveyCognitiveResult,
): CognitiveAbilityExportEvidence {
  const { frozen, unit, binding, rights, definition } = slot
  const result = child.result
  const identity = binding.assignedConfigIdentity
  const expectedConfigHash = definition.sessionSnapshot.configHash
  if (result.testType !== identity.testType || result.configVersion !== identity.configVersion
    || result.engineVersion !== identity.engineVersion || result.scoringVersion !== identity.scoringVersion
    || result.profile !== identity.profile || result.configHash !== expectedConfigHash
    || result.protocolSignature !== binding.protocolVersion.sha256 || result.referenceMode !== 'none'
    || canonicalHash(child.reference) !== canonicalHash(unit.childReference)) return hidden()

  const evidence = evidenceSchema.parse((unit.privateScoring as { cognitiveAbilityResearch?: unknown } | null)?.cognitiveAbilityResearch)
  const proven = projectSurveyMatrixResearchLedger(frozen, definition, child)
  if (!proven || canonicalHash(proven) !== canonicalHash(evidence)) return hidden()
  const facts = readCognitiveAbilityTaskFacts(evidence.taskFacts)
  if (facts.facts.attemptId !== parent.attemptId || facts.facts.bindingHash !== binding.bindingHash
    || facts.facts.sourceResultHash !== child.reference.resultHash || facts.facts.taskId !== binding.taskId) return hidden()

  const formal = new Set(binding.itemIds)
  const allowed = new Set(rights.allowedItemIds), responses = new Set(rights.responseItemIds)
  const presentationOrder = binding.permutation.map(index => binding.itemIds[index])
  const expectedTrials = presentationOrder.flatMap((itemId, sequenceIndex) =>
    allowed.has(itemId) ? [{ itemId, sequenceIndex }] : [])
  if (formal.size === 0 || allowed.size !== rights.allowedItemIds.length || responses.size !== rights.responseItemIds.length
    || [...allowed].some(id => !formal.has(id)) || [...responses].some(id => !allowed.has(id))
    || expectedTrials.length !== facts.facts.trials.length || facts.facts.trials.some((trial, index) =>
      trial.itemId !== expectedTrials[index].itemId || trial.sequenceIndex !== expectedTrials[index].sequenceIndex)) return hidden()
  const byItem = new Map(binding.optionsPermutation.map(item => [item.itemId, item.optionIds.length]))
  const byPosition = new Map(facts.facts.trials.map(trial => [trial.sequenceIndex, trial]))
  const ordinals = new Map(evidence.responseOrdinals.map(item => [item.sequenceIndex, item.ordinal]))
  if (ordinals.size !== evidence.responseOrdinals.length || [...ordinals].some(([index, ordinal]) => {
    const trial = byPosition.get(index)
    return !trial || trial.itemStatus !== 'VALID' || !responses.has(trial.itemId) || ordinal > (byItem.get(trial.itemId) ?? 0)
  })) return hidden()
  return {
    projectId, subjectKey: parent.participantId ?? parent.attemptId, attemptKey: parent.attemptId,
    ageBand: binding.ageBand, productId: binding.productId, batteryVersion: binding.batteryVersion,
    formVersion: binding.formVersion.version, bankVersion: binding.bankVersion.version, protocolVersion: binding.protocolVersion.version,
    consentVersion: binding.consentVersion, consentState: 'AUTHORIZED',
    frozenFacts: facts, choiceOrdinals: ordinals, permittedItemIds: allowed, permittedResponseItemIds: responses,
  }
}

async function authorizeProject(tx: Prisma.TransactionClient, actorId: string, tokenVersion: number, projectId: string) {
  const [owner] = await tx.$queryRaw<Array<{revision:number}>>`
    SELECT project.revision FROM survey_projects project
    JOIN users account ON account.id=project.owner_user_id AND account.account_domain='SURVEY'
      AND account.is_active AND NOT account.is_frozen AND account.token_version=${tokenVersion}
      AND (account.expires_at IS NULL OR account.expires_at>statement_timestamp())
    JOIN survey_researcher_grants grant_row ON grant_row.user_id=account.id AND grant_row.status='ACTIVE'
    JOIN survey_mfa_credentials mfa ON mfa.user_id=account.id AND mfa.enabled
    WHERE project.id=${projectId} AND project.owner_user_id=${actorId}
    LIMIT 1 FOR SHARE OF project,account,grant_row,mfa
  `
  return owner ?? hidden()
}

async function loadCurrentSurveyFinal(tx: Prisma.TransactionClient, input: SurveyResearchInput) {
  const [row] = await tx.$queryRaw<CandidateFinal[]>`
    SELECT final.attempt_id AS "attemptId", attempt.participant_id AS "participantId",
      final.publication_id AS "publicationId", final.definition_digest AS "definitionDigest",
      publication.definition_digest AS "publicationDigest", publication.compiled_snapshot AS "compiledSnapshot",
      final.results_hash AS "resultsHash", final.results_cipher AS "resultsCipher", consent.consent_version AS "consentVersion"
    FROM survey_wave_finals final
    JOIN survey_wave_attempts attempt ON attempt.id=final.attempt_id AND attempt.project_id=final.project_id AND attempt.wave_id=final.wave_id
      AND attempt.status='COMPLETED' AND attempt.excluded_at IS NULL
    JOIN survey_waves wave ON wave.id=final.wave_id AND wave.project_id=final.project_id
    JOIN survey_publications publication ON publication.id=final.publication_id AND publication.project_id=final.project_id
      AND publication.purpose='RESEARCH_ONLY'
    LEFT JOIN survey_participants participant ON participant.id=attempt.participant_id AND participant.project_id=final.project_id
    JOIN LATERAL (
      SELECT c.accepted,c.consent_version FROM survey_consents c
      WHERE c.project_id=final.project_id AND c.wave_id=final.wave_id AND c.attempt_id=attempt.id
        AND c.participant_id IS NOT DISTINCT FROM attempt.participant_id
      ORDER BY c.created_at DESC,c.id DESC LIMIT 1
    ) consent ON consent.accepted AND consent.consent_version=publication.consent_version
    WHERE final.id=${input.finalId} AND final.project_id=${input.projectId} AND final.wave_id=${input.waveId}
      AND (attempt.participant_id IS NULL OR participant.status IN ('ACTIVE','REVOKED'))
      AND NOT EXISTS (SELECT 1 FROM survey_sample_reviews review
        WHERE review.attempt_id=attempt.id AND review.project_id=final.project_id AND review.wave_id=final.wave_id AND review.verdict='EXCLUDED')
      AND octet_length(final.results_cipher)<=2097152 AND octet_length(publication.compiled_snapshot::text)<=2097152
    LIMIT 1 FOR SHARE OF final,attempt,wave,publication
  `
  return row ?? hidden()
}

function exportProjectSecret(projectId: string): Buffer {
  const secret = process.env.ASSET_SIGNING_SECRET
  if (!secret || secret.length < 32) throw new SurveyAnalyticsError(503, '研究导出签名服务尚未配置')
  return createHmac('sha256', secret).update(JSON.stringify(['cognitive-ability-research-v1', projectId])).digest()
}

/** Read one owned immutable FINAL and its verified native child receipts.
 * Current withdrawal shares the same locked project authority as Survey exports. */
export async function readCognitiveAbilitySurveyResearchPage(req: Request, input: SurveyResearchInput) {
  assertRecentSurveyMfa(req)
  const actorId = req.user?.userId, tokenVersion = req.user?.tokenVersion
  if (!actorId || !Number.isSafeInteger(tokenVersion) || req.user?.accountDomain !== 'SURVEY') return hidden()
  if (!Number.isSafeInteger(input.offset ?? 0) || (input.offset ?? 0) < 0 || (input.offset ?? 0) > 4000) {
    throw new SurveyAnalyticsError(400, '认知试次分页位置无效')
  }
  const projectSecret = exportProjectSecret(input.projectId)
  return prisma.$transaction(async tx => {
    const owner = await authorizeProject(tx, actorId, tokenVersion!, input.projectId)
    const row = await loadCurrentSurveyFinal(tx, input)
    let slots: PreparedAbilitySlot[]
    try {
      const snapshot = row.compiledSnapshot as ResearchFrozenPublication
      const final = decryptUnifiedRuntimePayload<SurveyComputedFinal>(row.resultsCipher)
      if (row.definitionDigest !== row.publicationDigest || canonicalHash(snapshot) !== row.definitionDigest
        || canonicalHash(final) !== row.resultsHash || final.schemaVersion !== 1 || final.definitionDigest !== row.definitionDigest) {
        return hidden()
      }
      slots = prepareSlots(snapshot, final, row)
    } catch {
      return hidden()
    }
    if (!slots.length || slots.length > 4) return hidden()
    const children = await loadSurveyCognitiveResults(tx, {
      projectId: input.projectId, waveId: input.waveId, attemptId: row.attemptId, publicationId: row.publicationId,
      references: slots.map(slot => slot.unit.childReference),
    })
    const bySlot = new Map(children.map(child => [child.reference.slotKey, child]))
    let evidence: CognitiveAbilityExportEvidence[]
    try {
      evidence = slots.map(slot => {
        const child = bySlot.get(slot.frozen.instrumentKey)
        if (!child) return hidden()
        return projectVerifiedChild(input.projectId, row, slot, child)
      })
    } catch {
      return hidden()
    }
    return exportCognitiveAbilityResearchPage({
      access: { projectId: input.projectId, actorId, canExport: true }, projectSecret, evidence,
      offset: input.offset, pageRows: 500,
      recordAudit: async event => {
        await tx.surveyEvent.create({data:{
          id: randomUUID(), actorUserId: actorId, projectId: input.projectId, action: 'RESEARCH_EXPORT_DOWNLOADED',
          metadata: { format: 'COGNITIVE_ABILITY_TRIAL_LONG', waveId: input.waveId, sourceRevision: owner.revision,
            sourceFinalHash: row.resultsHash, exportHash: event.exportHash, attemptCount: event.attemptCount, rowCount: event.rowCount },
        }})
      },
    }).catch(cause => {
      if (cause instanceof ResearchExportOffsetError) throw new SurveyAnalyticsError(400, '认知试次分页位置无效')
      throw cause
    })
  })
}
