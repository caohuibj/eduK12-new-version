import type { Prisma } from '@prisma/client'
import {
  readVerifiedCompositionStart,
  readVerifiedEducationStart,
  type VerifiedEducationStart,
} from '../../assessment-run/education-start-context'
import { RelationalAssessmentError } from '../../assessment-relational/errors'
import { createSqlRelationalAssignmentRepository } from '../../assessment-relational/repository'
import { cognitiveProfileArtifactHash } from '../../assessment-authorization/cognitive-profile-artifact'
import type { CompositePublicationCognitiveSlot, CompositePublicationPlanV1 } from '../../assessment-runtime/composite-publication-plan'
import { computeProtocolSignature } from '../../cognitive/v2/canonical'
import { getCognitiveV2TaskDefinition } from '../../cognitive/v2/registry'
import { createSessionConfigSnapshot } from '../../cognitive/v2/session-snapshot'
import {
  CognitiveAbilityAdmissionError,
  cognitiveAbilityPermissionDigest,
  type CognitiveAbilityAdmissionEvidence,
} from '../contract/admission'
import { freezeCognitiveAbilityBinding, type CognitiveAbilityBinding, type FrozenCognitiveAbilityBinding } from '../contract/freeze'
import { cognitiveAbilityTeacherConsentPolicy, cognitiveAbilityTeacherConsentVersion } from '../contract/teacher-consent'
import { compileCognitiveAbilityRightsApproval } from '../contract/rights'
import {
  assertNativeMemorySpeedBinding,
  loadControlledMemorySpeedMaterial,
  resolveControlledMemorySpeedTask,
} from '../memory-speed/native-material'
import { controlledReasoningForm, loadControlledReasoningMaterial, resolveControlledReasoningTask } from '../reasoning/material'
import {
  assertMatrixSessionBinding,
  loadControlledMatrixMaterial,
  resolveControlledMatrixTask,
} from './matrix-material'
import { readCognitiveAbilityEducationGrant } from './entry-admission-grants'
import {
  isVerifiedCognitiveAbilityEducationReview,
  loadCognitiveAbilityEducationReview,
  type CognitiveAbilityEducationReview,
} from './entry-admission-review'
import { compileCognitiveAbilityPublication, type CognitiveAbilityPublicationSource } from './publication'

const unavailable = (): never => { throw new CognitiveAbilityAdmissionError('ENTRY_UNAVAILABLE') }
const noConsent = (): never => { throw new CognitiveAbilityAdmissionError('CONSENT_REQUIRED') }

type Assignment = Parameters<typeof readCognitiveAbilityEducationGrant>[1]['assignment']
type RelationalStart = {
  assignmentRef: string
  subjectUserId: string
  respondentUserId: string
  consentId: string | null
}

function controlledTask(slot: CompositePublicationCognitiveSlot) {
  const { engineVersion, scoringVersion } = slot.sessionSnapshot
  return resolveControlledMatrixTask(slot.testType, engineVersion, scoringVersion)
    ?? resolveControlledReasoningTask(slot.testType, engineVersion, scoringVersion)
    ?? resolveControlledMemorySpeedTask(slot.testType, engineVersion, scoringVersion)
}

function verifyPrivateForm(
  slot: CompositePublicationCognitiveSlot,
  binding: FrozenCognitiveAbilityBinding,
  reviewed: CognitiveAbilityEducationReview['payload']['slots'][number],
  variant: CognitiveAbilityEducationReview['payload']['selection']['variant'],
  form: CognitiveAbilityEducationReview['payload']['selection']['form'],
) {
  const { testType, engineVersion, scoringVersion, config } = slot.sessionSnapshot
  const materialSha = (config as { materialSha256?: string })?.materialSha256
  if (!materialSha || !reviewed.bankFiles.some(file => file.sha256 === materialSha)) unavailable()
  const matrix = resolveControlledMatrixTask(testType, engineVersion, scoringVersion)
  if (matrix) {
    const material = loadControlledMatrixMaterial(matrix, config)
    const isHighRange = material.form.kind === 'ENMR_HIGH_RANGE'
    if (material.form.role !== form || isHighRange !== (variant === 'high_range')) unavailable()
    assertMatrixSessionBinding(matrix, material, binding)
    return
  }
  const reasoning = resolveControlledReasoningTask(testType, engineVersion, scoringVersion)
  if (reasoning) {
    controlledReasoningForm(reasoning, loadControlledReasoningMaterial(reasoning, config), binding)
    return
  }
  const memory = resolveControlledMemorySpeedTask(testType, engineVersion, scoringVersion)
  if (!memory) return unavailable()
  assertNativeMemorySpeedBinding(memory, loadControlledMemorySpeedMaterial(memory, config), binding)
}

export async function readCognitiveAbilityEducationConsent(
  tx: Prisma.TransactionClient,
  review: CognitiveAbilityEducationReview,
  identity: RelationalStart,
  now: Date,
): Promise<NonNullable<CognitiveAbilityAdmissionEvidence['consent']>> {
  if (!isVerifiedCognitiveAbilityEducationReview(review) || !identity.consentId) return noConsent()
  const { payload } = review
  if (identity.assignmentRef !== payload.assignmentId || identity.subjectUserId !== payload.subjectId
    || identity.respondentUserId !== payload.subjectId) return noConsent()
  const repository = createSqlRelationalAssignmentRepository(tx)
  const assignment = await repository.findById(identity.assignmentRef)
  if (!assignment || assignment.policyDomain !== 'ORGANIZATION_RUN' || !assignment.consentId
    || assignment.subjectUserId !== payload.subjectId || assignment.respondentUserId !== payload.subjectId
    || assignment.relationshipKind !== 'SELF' || assignment.perspective !== 'SELF_REPORT'
    || (payload.entryType === 'TEACHER' && (assignment.visibilityPolicyKey !== cognitiveAbilityTeacherConsentPolicy
      || payload.consent.version !== cognitiveAbilityTeacherConsentVersion))
    || !['OPEN', 'STARTED'].includes(assignment.status) || assignment.revokedAt) return noConsent()

  const ids = [assignment.consentId, identity.consentId, ...(payload.consent.guardianConsentId ? [payload.consent.guardianConsentId] : [])]
  await tx.$queryRaw`SELECT id FROM assessment_attempt_consents
    WHERE id=ANY(${ids}::text[]) OR id IN (SELECT prior_consent_id FROM assessment_attempt_consents WHERE id=ANY(${ids}::text[]))
    ORDER BY id FOR SHARE`
  const accepted = await repository.resolveAcceptedConsent(assignment).catch(cause => {
    if (cause instanceof RelationalAssessmentError) return noConsent()
    throw cause
  })
  if (!accepted || accepted.consentId !== identity.consentId) return noConsent()
  const self = await tx.assessmentAttemptConsent.findUnique({ where: { id: accepted.consentId },
    include: { supersedingConsent: { select: { id: true } } },
  })
  if (!self || self.respondentType !== 'SELF' || self.consentVersion !== payload.consent.version || self.consentHash !== payload.consent.hash
    || !self.acceptedAt || self.acceptedAt > now || self.revokedAt || self.supersedingConsent) return noConsent()

  if (payload.consent.guardianConsentId) {
    const guardian = await tx.assessmentAttemptConsent.findUnique({ where: { id: payload.consent.guardianConsentId },
      include: { priorConsent: { select: { revokedAt: true } }, supersedingConsent: { select: { id: true } } },
    })
    if (!guardian || guardian.respondentType !== 'PARENT' || !guardian.respondentUserId
      || guardian.subjectUserId !== payload.subjectId || guardian.respondentUserId === payload.subjectId
      || guardian.purpose !== self.purpose || guardian.visibilityScope !== self.visibilityScope
      || guardian.consentVersion !== self.consentVersion || guardian.consentHash !== payload.consent.guardianHash
      || !guardian.acceptedAt || guardian.acceptedAt > now || guardian.revokedAt || guardian.priorConsent?.revokedAt || guardian.supersedingConsent) return noConsent()
    const [current] = await tx.$queryRaw<Array<{ id: string }>>`SELECT p.id FROM parent_student_relationships p
      JOIN users guardian ON guardian.id=p.parent_user_id
      WHERE p.parent_user_id=${guardian.respondentUserId} AND p.student_user_id=${payload.subjectId}
      AND p.status='ACTIVE' AND p.approved_at<=${now} AND p.revoked_at IS NULL
      AND guardian.role='PARENT' AND guardian.account_domain='SCHOOL' AND guardian.is_active AND NOT guardian.is_frozen
      AND (guardian.expires_at IS NULL OR guardian.expires_at>${now}) ORDER BY p.id LIMIT 1 FOR SHARE OF p,guardian`
    if (!current) return noConsent()
  }
  return { version: self.consentVersion, hash: self.consentHash, guardianHash: payload.consent.guardianHash }
}

/** The ordinary School/Teacher START has already authenticated and admitted an
 * exact education Run. This adds the controlled battery constraints before an
 * attempt row is written. Ordinary composite plans pass through unchanged.
 * The caller persists the returned plan in the same existing transaction.
 */
export async function admitCognitiveAbilityEducationPlan(tx: Prisma.TransactionClient, input: {
  plan: CompositePublicationPlanV1
  recipientId: string
  identity: RelationalStart | undefined
  educationStart: VerifiedEducationStart | undefined
  assignments: ReadonlyMap<string, Assignment | null | undefined>
  now: Date
}): Promise<CompositePublicationPlanV1> {
  const { plan, recipientId, educationStart, identity, assignments, now } = input
  const cognitive = plan.slots.filter((slot): slot is CompositePublicationCognitiveSlot => slot.unitType === 'COGNITIVE')
  if (!cognitive.some(slot => controlledTask(slot) || slot.sessionSnapshot.cognitiveAbilityBinding)) return plan
  if (!educationStart || !identity || identity.subjectUserId !== identity.respondentUserId || !recipientId
    || plan.slots.some(slot => slot.unitType !== 'COGNITIVE') || plan.flowDefinition != null) return unavailable()

  const context = { tx, compositeId: plan.compositeId, assignmentRef: identity.assignmentRef,
    subjectUserId: identity.subjectUserId, respondentUserId: identity.respondentUserId,
  }
  const entryType = readVerifiedEducationStart(educationStart, context)
  const composition = readVerifiedCompositionStart(educationStart, context)
  const expectedVariant = entryType === 'TEACHER' ? 'TEACHER:SELF' : 'STUDENT:SELF'
  const origin = composition?.binding.origin
  if (!origin || origin.entry !== entryType || origin.variantKey !== expectedVariant || origin.ownerUserId !== recipientId) return unavailable()

  const envelopes = await tx.$queryRaw<Array<{ organizationId: string }>>`SELECT e.organization_id AS "organizationId"
    FROM assessment_run_executions e JOIN assessment_runs r ON r.id=e.run_id AND r.organization_id=e.organization_id
    WHERE e.relational_assignment_id=${identity.assignmentRef} AND r.status='PUBLISHED'
      AND e.status IN ('ASSIGNED','STARTED') FOR SHARE OF r,e`
  if (envelopes.length !== 1 || envelopes[0].organizationId !== origin.organizationId) return unavailable()
  const scope = { entryType, organizationId: envelopes[0].organizationId, recipientId, compositeId: plan.compositeId,
    assignmentId: identity.assignmentRef, subjectId: identity.subjectUserId,
  }
  const admitted = await loadCognitiveAbilityEducationReview(scope, now)
  if (!admitted) return unavailable()
  const review = admitted.payload
  if (review.selection.variant === 'high_range' && review.purpose !== 'CONTROLLED_RESEARCH') return unavailable()
  if (review.slots.length !== cognitive.length || !cognitive.every(slot => controlledTask(slot))) return unavailable()
  const consent = await readCognitiveAbilityEducationConsent(tx, admitted, identity, now)

  const resolveSlot = async (slotKey: string): Promise<CognitiveAbilityPublicationSource | null> => {
    const release = review.slots.find(entry => entry.slotKey === slotKey)
    if (!release) return null
    const oldSlot = cognitive.find(slot => slot.itemId === release.itemId)
    const assignment = assignments.get(release.itemId)
    if (!oldSlot || !assignment || assignment.createdBy !== recipientId || oldSlot.sessionSnapshot.cognitiveAbilityBinding) return unavailable()
    const task = controlledTask(oldSlot)
    if (!task || task !== slotKey) return unavailable()
    const source = await readCognitiveAbilityEducationGrant(tx, { entry: entryType, organizationId: scope.organizationId, assignment })
    const { artifact, selectedBinding, policy } = source
    if (cognitiveProfileArtifactHash(artifact) !== release.profileArtifactHash || !artifact.execution
      || artifact.execution.referenceDefinitions.length || artifact.identity.testType !== oldSlot.testType) return unavailable()
    const native = artifact.identity
    const definition = getCognitiveV2TaskDefinition(native.testType, native.engineVersion, native.scoringVersion)
    if (!definition) return unavailable()

    const rights = compileCognitiveAbilityRightsApproval({
      bankVersion: release.bankVersion, bankFiles: release.bankFiles, approvedEvidence: release.rightsApproval,
    })
    const binding: CognitiveAbilityBinding = {
      productId: review.selection.productId, batteryVersion: review.batteryVersion,
      taskId: task === 'T12-T13' ? 'T12' : task,
      entryType, ageBand: review.selection.ageBand, ageMonths: admitted.ageMonthsAtStart,
      assignedConfigIdentity: { configId: native.configId, testType: native.testType, configVersion: native.configVersion,
        engineVersion: native.engineVersion, scoringVersion: native.scoringVersion, reportVersion: native.reportDefinitionVersion, profile: native.profile,
      },
      bankVersion: release.bankVersion, formVersion: release.formVersion, rubricVersion: release.rubricVersion,
      protocolVersion: { key: artifact.protocol.key, version: artifact.protocol.version, sha256: computeProtocolSignature(artifact.protocol) },
      rightsVersion: rights.rightsVersion, calibrationVersion: null, normVersion: null, compositeVersion: null,
      reportVersion: { key: native.testType, version: native.reportDefinitionVersion, sha256: native.reportHash },
      practiceItemIds: release.practiceItemIds, itemIds: release.itemIds, permutation: release.permutation,
      optionsPermutation: release.optionsPermutation, assessorMode: 'SELF', deviceMode: review.deviceMode, locale: review.locale,
      consentVersion: consent.version, permissionHash: selectedBinding.bindingHash,
    }
    const admission: CognitiveAbilityAdmissionEvidence = {
      sourceStatus: 'PUBLISHED', entryType, assignedConfigIdentity: binding.assignedConfigIdentity,
      protocolVersion: binding.protocolVersion, entryPolicy: policy, grantHash: selectedBinding.bindingHash,
      consent, examinerGrantHash: null, reviewedReleaseHash: admitted.reviewHash, rights, allowedDeviceModes: [review.deviceMode], allowedAssessorModes: ['SELF'],
    }
    binding.permissionHash = cognitiveAbilityPermissionDigest(binding, review.purpose, admission)
    const compiledRuntime = artifact.execution.compiledRuntime
    const sessionSnapshot = createSessionConfigSnapshot({
      definition: { ...definition, protocol: artifact.protocol, presentation: artifact.execution.presentation ?? undefined },
      configVersion: native.configVersion, config: artifact.resolvedConfig, frozenAt: now,
      runtime: { runtimeGeneration: 'UNIFIED_V1', compiledRuntime },
    })
    const slot = { ...oldSlot, compiledRuntime, sessionSnapshot, definitionHash: sessionSnapshot.configHash,
      resolvedConfigHash: native.resolvedConfigHash, profile: native.profile, frozenReport: artifact.resolvedReport,
    }
    verifyPrivateForm(slot, freezeCognitiveAbilityBinding(binding), release, review.selection.variant, review.selection.form)
    return { form: review.selection.form, expectedEnvelopeCount: 1, abilityBinding: binding, selectedConfiguration: selectedBinding, artifact, admission, slot }
  }

  return compileCognitiveAbilityPublication({
    compositeId: plan.compositeId, selection: review.selection, now, use: review.purpose,
    scope: { product: entryType, recipientId, organizationId: scope.organizationId },
    release: { status: review.status, compositeId: review.compositeId, entryType: review.entryType,
      productId: review.selection.productId, batteryVersion: review.batteryVersion, blueprintHash: review.blueprintHash,
    },
    resolveSlot, resolveCombinedDigitSpan: () => resolveSlot('T12-T13'),
  })
}
