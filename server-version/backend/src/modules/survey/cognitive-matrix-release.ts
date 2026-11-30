import { createPublicKey, verify, type KeyObject } from 'node:crypto'
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { canonicalHash, canonicalJsonBytes, retainImmutableCanonicalValue } from '../assessment-runtime/canonical'
import { cognitiveProfileArtifactHash } from '../assessment-authorization/cognitive-profile-artifact'
import {
  assertCognitiveAbilityAdmission, cognitiveAbilityPermissionDigest, type CognitiveAbilityAdmissionEvidence,
} from '../cognitive-ability/contract/admission'
import {
  cognitiveAbilityDigest, cognitiveAbilityFormDigest, cognitiveAbilityVersionRefSchema, freezeCognitiveAbilityBinding,
  type CognitiveAbilityBinding,
} from '../cognitive-ability/contract/freeze'
import { cognitiveAbilityProducts } from '../cognitive-ability/contract/manifest'
import { cognitiveAbilityRightsEvidenceSchema, compileCognitiveAbilityRightsApproval } from '../cognitive-ability/contract/rights'
import {
  controlledMatrixConfigSchema, loadControlledMatrixMaterial, matrixControlledVersion, resolveControlledMatrixTask,
} from '../cognitive-ability/runtime/matrix-material'
import { computeProtocolSignature } from '../cognitive/v2/canonical'
import { getContentRelease } from '../measurement-content/repository'
import { formDraftSchema } from '../assessment-core/form/definition'
import type { CatalogSourceRef } from './catalog.sources'
import { surveyControlledMatrixScopeSchema } from './cognitive-matrix-control.definition'
import { compileSurveyCognitiveProfile, surveyCognitiveProfilePointerSchema } from './cognitive-profile.definition'
import { isSurveyControlledMatrixSourceSnapshot } from './cognitive-profile.source'
import type { SurveyFlowDraft } from './flow.definition'
import type { ResearchFrozenUnit } from './publication.service'
import { SurveyWaveError } from './waves.service'

const id = z.string().guid()
const digest = cognitiveAbilityDigest
const itemKey = cognitiveAbilityVersionRefSchema.shape.key
const scopeSchema = z.object({ projectId: id, waveId: id, draftId: id }).strict()
const signedReview = scopeSchema.extend({
  schemaVersion: z.literal(1),
  status: z.literal('PUBLISHED'),
  entryType: z.literal('SURVEY'),
  purpose: z.literal('CONTROLLED_RESEARCH'),
  waveRevision: z.number().int().safe().nonnegative(),
  draftRevision: z.number().int().safe().nonnegative(),
  consentVersion: z.number().int().safe().positive(),
  consentTemplateHash: digest,
  profileArtifactHash: digest,
  grantHash: digest,
  expertReviewHash: digest,
  validFrom: z.string().datetime(),
  validUntil: z.string().datetime(),
  ageBand: z.enum(['A5', 'A6', 'A7']),
  ageQuestion: surveyControlledMatrixScopeSchema.shape.ageQuestion,
  ageFormSourceDigest: digest,
  bankVersion: cognitiveAbilityVersionRefSchema,
  materialSha256: digest,
  formHash: digest,
  locale: z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,4}$/),
  rightsApproval: cognitiveAbilityRightsEvidenceSchema,
  researchExport: z.object({
    allowedItemIds: z.array(itemKey).min(1).max(30),
    responseItemIds: z.array(itemKey).max(30),
  }).strict().optional(),
}).strict()
const envelopeSchema = z.object({ payload: z.unknown(), signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/) }).strict()
type ReviewScope = z.infer<typeof scopeSchema>
type SurveyMatrixReview = z.infer<typeof signedReview>
export type SurveyMatrixConsentTemplate = { version: number; text: string; linkageNoticeConfirmed: boolean }

const maxReviewBytes = 256 * 1024
const unavailable = (): never => { throw new SurveyWaveError(409, '此波次的原生矩阵来源尚无可用的精确审核或授权') }
const invalidRouting = (): never => { throw new SurveyWaveError(409, '原生矩阵需要先完成已审核的分龄单选表单，并按其精确选项进入测验') }

export const surveyMatrixReviewSigningBytes = (payload: unknown) => canonicalJsonBytes({
  domain: 'EDUK12_COGNITIVE_ABILITY_SURVEY_MATRIX_REVIEW_V1', payload,
})

export function surveyMatrixConsentTemplateHash(consent: SurveyMatrixConsentTemplate) {
  return canonicalHash({ text: consent.text, version: consent.version, linkedConfirmed: consent.linkageNoticeConfirmed })
}

/** Exact per-wave authorization over one private executable archive. */
export function verifySurveyMatrixReview(input: {
  envelope: unknown; scope: ReviewScope; key: KeyObject; now: Date
}) {
  const { key, scope, now } = input
  if (key.type !== 'public' || key.asymmetricKeyType !== 'ed25519' || !Number.isFinite(now.getTime())) return null
  const parsed = envelopeSchema.safeParse(input.envelope)
  if (!parsed.success) return null
  const checked = signedReview.safeParse(parsed.data.payload)
  if (!checked.success) return null
  const payload = checked.data
  const signature = Buffer.from(parsed.data.signature, 'base64url')
  if (signature.length !== 64 || signature.toString('base64url') !== parsed.data.signature
    || payload.projectId !== scope.projectId || payload.waveId !== scope.waveId || payload.draftId !== scope.draftId
    || Date.parse(payload.validFrom) > now.getTime() || Date.parse(payload.validUntil) <= now.getTime()
    || !verify(null, surveyMatrixReviewSigningBytes(payload), key, signature)) return null

  try {
    const rights = compileCognitiveAbilityRightsApproval({
      bankVersion: payload.bankVersion,
      bankFiles: [{ fileId: payload.materialSha256 + '.json', sha256: payload.materialSha256 }],
      approvedEvidence: payload.rightsApproval,
    })
    if (!rights.uses.includes('CONTROLLED_RESEARCH') || !rights.entryTypes.includes('SURVEY')
      || !rights.locales.includes(payload.locale) || Date.parse(rights.validFrom) > now.getTime()
      || Date.parse(rights.validUntil) <= now.getTime()) return null
    const exportPolicy = payload.researchExport
    if (exportPolicy && (new Set(exportPolicy.allowedItemIds).size !== exportPolicy.allowedItemIds.length
      || new Set(exportPolicy.responseItemIds).size !== exportPolicy.responseItemIds.length
      || exportPolicy.responseItemIds.some(itemId => !exportPolicy.allowedItemIds.includes(itemId)))) return null
    return retainImmutableCanonicalValue({ payload, rights, reviewHash: canonicalHash(payload) })
  } catch {
    return null
  }
}

async function loadSurveyMatrixReview(scope: ReviewScope, now: Date) {
  const directory = process.env.COGNITIVE_ABILITY_PRIVATE_REVIEW_DIR
  const publicKey = process.env.COGNITIVE_ABILITY_REVIEW_PUBLIC_KEY
  if (!directory || !publicKey || !scopeSchema.safeParse(scope).success) return null
  try {
    const filename = join(directory, 'survey-' + scope.waveId + '-' + scope.draftId + '.json')
    const file = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const stats = await file.stat()
      if (!stats.isFile() || stats.size < 1 || stats.size > maxReviewBytes) return null
      const data = Buffer.alloc(stats.size + 1)
      let offset = 0
      while (offset < data.length) {
        const { bytesRead } = await file.read(data, offset, data.length - offset, offset)
        if (!bytesRead) break
        offset += bytesRead
      }
      if (offset !== stats.size) return null
      return verifySurveyMatrixReview({
        envelope: JSON.parse(data.subarray(0, offset).toString('utf8')),
        scope, now, key: createPublicKey(publicKey),
      })
    } finally {
      await file.close()
    }
  } catch {
    return null
  }
}

/** Current operator and rights authority is checked for new admission only. */
export async function assertSurveyMatrixReviewCurrent(input: ReviewScope & { reviewedReleaseHash: string; now: Date }) {
  const { now, reviewedReleaseHash, ...scope } = input
  const reviewed = await loadSurveyMatrixReview(scope, now)
  if (!reviewed || reviewed.reviewHash !== reviewedReleaseHash) return unavailable()
}

export function isSurveyControlledMatrixCatalogUnit(unit: ResearchFrozenUnit) {
  const provenance = unit.sourceProvenance
  if (unit.kind !== 'COGNITIVE' || provenance?.cognitiveAbilityControlledMatrix !== true
    || !provenance.source || typeof provenance.source !== 'object') return false
  return isSurveyControlledMatrixSourceSnapshot({ ref: provenance.source as CatalogSourceRef, provenance })
}

/** Require the exact approved adult option to be the only route into R01. */
export function assertSurveyMatrixAgeRouting(input: {
  units: readonly ResearchFrozenUnit[]
  matrixInstrumentKey: string
  flow: SurveyFlowDraft
  ageQuestion: SurveyMatrixReview['ageQuestion']
  ageFormSourceDigest: string
}) {
  const { units, matrixInstrumentKey, flow, ageQuestion, ageFormSourceDigest } = input
  const { instrumentKey, answerKey, optionKey } = ageQuestion
  const form = units.find(unit => unit.kind === 'FORM' && unit.instrumentKey === instrumentKey)
  if (!form || form.sourceDigest !== ageFormSourceDigest) return invalidRouting()
  if (!form.compiledDefinition || typeof form.compiledDefinition !== 'object' || Array.isArray(form.compiledDefinition)) return invalidRouting()
  const { materials: _, ...core } = form.compiledDefinition as Record<string, unknown>
  const normalized = formDraftSchema.safeParse(core)
  if (!normalized.success) return invalidRouting()
  const question = normalized.data.pages.flatMap(page => page.questions).find(row => row.itemKey === answerKey)
  if (!question || question.type !== 'SINGLE' || !question.required || question.displayIf
    || question.otherOptionKey === optionKey || !question.options.some(option => option.optionKey === optionKey)) return invalidRouting()
  const blocks = flow.blocks
  const ageAt = blocks.findIndex(block => block.kind === 'INSTRUMENT' && block.instrumentKey === instrumentKey)
  const matrixAt = blocks.findIndex(block => block.kind === 'INSTRUMENT' && block.instrumentKey === matrixInstrumentKey)
  const condition = { op: 'EQUALS', field: { source: 'ANSWER', instrumentKey, itemKey: answerKey }, value: optionKey }
  if (ageAt < 0 || matrixAt <= ageAt || blocks[ageAt].when || !blocks[matrixAt].when
    || canonicalHash(blocks[matrixAt].when) !== canonicalHash(condition)) return invalidRouting()
  if (flow.experiment?.mode === 'QUESTIONNAIRE_VARIANTS' && flow.experiment.groups.some(group =>
    group.instrumentKeys?.includes(matrixInstrumentKey) && !group.instrumentKeys.includes(instrumentKey))) return invalidRouting()
}

/** Upgrade only the active, immutable catalog pointer inside the existing
 * locked Wave publication transaction. The material remains private. */
export async function freezeSurveyMatrixCatalogUnit(tx: Prisma.TransactionClient, input: {
  projectId: string
  waveId: string
  waveRevision: number
  consent: SurveyMatrixConsentTemplate
  now: Date
  unit: ResearchFrozenUnit
  units: readonly ResearchFrozenUnit[]
  flow: SurveyFlowDraft
}): Promise<ResearchFrozenUnit> {
  const { projectId, waveId, waveRevision, consent, now, unit, units, flow } = input
  if (!isSurveyControlledMatrixCatalogUnit(unit) || !unit.sourceProvenance
    || unit.sourceProvenance.surveyPackage || unit.sourceProvenance.packageBindingIdentity) return unavailable()
  const { sourceProvenance } = unit
  const reviewed = await loadSurveyMatrixReview({ projectId, waveId, draftId: unit.draftId }, now)
  if (!reviewed) return unavailable()
  const { payload, rights, reviewHash } = reviewed
  const consentHash = surveyMatrixConsentTemplateHash(consent)
  if (payload.waveRevision !== waveRevision || payload.draftRevision !== unit.draftRevision
    || payload.consentVersion !== consent.version || payload.consentTemplateHash !== consentHash
    || payload.profileArtifactHash !== unit.sourceDigest) return unavailable()

  assertSurveyMatrixAgeRouting({ units, matrixInstrumentKey: unit.instrumentKey, flow,
    ageQuestion: payload.ageQuestion, ageFormSourceDigest: payload.ageFormSourceDigest })
  const { readCognitiveAbilitySurveyGrant } = await import('../cognitive-ability/runtime/entry-admission-grants')
  const { artifact, selectedBinding, policy } = await readCognitiveAbilitySurveyGrant(tx, { projectId, sourceProvenance })
  const native = artifact.identity
  if (selectedBinding.bindingHash !== payload.grantHash || !artifact.execution
    || cognitiveProfileArtifactHash(artifact) !== payload.profileArtifactHash || native.profile !== 'research'
    || resolveControlledMatrixTask(native.testType, native.engineVersion, native.scoringVersion) !== 'R01') return unavailable()
  const pointer = surveyCognitiveProfilePointerSchema.safeParse(unit.compiledDefinition)
  if (!pointer.success || pointer.data.artifactHash !== payload.profileArtifactHash || pointer.data.maxTrials !== 1
    || pointer.data.configurationHash !== canonicalHash(native) || pointer.data.measurementDigest !== unit.scoringDigest) return unavailable()

  const config = controlledMatrixConfigSchema.safeParse(artifact.resolvedConfig)
  if (!config.success || config.data.materialSha256 !== payload.materialSha256
    || config.data.originalFormHash !== payload.formHash) return unavailable()
  const material = loadControlledMatrixMaterial('R01', config.data)
  const { form } = material
  if (form.kind !== 'ENMR_FIXED' || form.eligibility.band !== payload.ageBand
    || canonicalHash(material.bankVersion) !== canonicalHash(payload.bankVersion)
    || [...material.items.values()].some(item => item.reviewStatus !== 'APPROVED' || item.rightsStatus !== 'ALLOWED')) return unavailable()
  const exportPolicy = payload.researchExport
  if (exportPolicy?.allowedItemIds.some(itemId => !form.orderedItemIds.includes(itemId))) return unavailable()

  const formData = {
    bankVersion: material.bankVersion,
    practiceItemIds: [...form.practiceItemIds],
    itemIds: [...form.orderedItemIds],
    permutation: form.orderedItemIds.map((_, index) => index),
    optionsPermutation: [...form.orderedItemIds, ...form.practiceItemIds].map(itemId => {
      const optionIds = [...form.optionsPermutation[itemId]]
      return { itemId, optionIds, permutation: optionIds.map((_, index) => index) }
    }),
  }
  const binding: CognitiveAbilityBinding = {
    ...formData, productId: 'ENMR', taskId: 'R01', batteryVersion: cognitiveAbilityProducts.ENMR.batteryVersion,
    ageBand: payload.ageBand, ageMonths: null, entryType: 'SURVEY', deviceMode: 'DESKTOP', assessorMode: 'SELF', locale: payload.locale,
    assignedConfigIdentity: {
      configId: native.configId, testType: native.testType, configVersion: native.configVersion, engineVersion: native.engineVersion,
      scoringVersion: native.scoringVersion, reportVersion: native.reportDefinitionVersion, profile: native.profile,
    },
    formVersion: { key: form.formId, version: matrixControlledVersion, sha256: cognitiveAbilityFormDigest(formData) },
    protocolVersion: { key: artifact.protocol.key, version: artifact.protocol.version, sha256: computeProtocolSignature(artifact.protocol) },
    rightsVersion: rights.rightsVersion,
    reportVersion: { key: native.testType, version: native.reportDefinitionVersion, sha256: native.reportHash },
    rubricVersion: null, calibrationVersion: null, normVersion: null, compositeVersion: null,
    consentVersion: String(consent.version), permissionHash: selectedBinding.bindingHash,
  }
  // The publication records the approved consent document. Participant
  // consent remains a separate authority in the Survey START transaction.
  const admission: CognitiveAbilityAdmissionEvidence = {
    sourceStatus: 'PUBLISHED', entryType: 'SURVEY', entryPolicy: policy, assignedConfigIdentity: binding.assignedConfigIdentity,
    protocolVersion: binding.protocolVersion, allowedDeviceModes: ['DESKTOP'], allowedAssessorModes: ['SELF'],
    grantHash: selectedBinding.bindingHash, consent: { version: binding.consentVersion, hash: consentHash, guardianHash: null },
    examinerGrantHash: null, rights,
  }
  binding.permissionHash = cognitiveAbilityPermissionDigest(binding, 'CONTROLLED_RESEARCH', admission)
  assertCognitiveAbilityAdmission({ binding, use: 'CONTROLLED_RESEARCH', evidence: admission, now })
  const frozenBinding = freezeCognitiveAbilityBinding(binding)
  const measurement = await getContentRelease(tx, native.measurement.releaseId, true)
  if (!measurement || measurement.layer !== 'MEASUREMENT' || measurement.status !== 'PUBLISHED') return unavailable()
  const compiled = compileSurveyCognitiveProfile(artifact, measurement, {
    binding: frozenBinding,
    scope: { schemaVersion: 1, projectId, waveId, grantHash: selectedBinding.bindingHash,
      consentVersion: binding.consentVersion, reviewedReleaseHash: reviewHash, ageQuestion: payload.ageQuestion },
  })
  const provenance = { ...sourceProvenance }
  delete provenance.cognitiveAbilityResearchExport
  return {
    ...unit, compiledDefinition: compiled, scoringDigest: compiled.measurementDigest,
    sourceProvenance: { ...provenance,
      ...(exportPolicy ? { cognitiveAbilityResearchExport: {
        schemaVersion: 1, rightsVersion: rights.rightsVersion,
        allowedItemIds: exportPolicy.allowedItemIds, responseItemIds: exportPolicy.responseItemIds,
      } } : {}),
    },
  }
}
