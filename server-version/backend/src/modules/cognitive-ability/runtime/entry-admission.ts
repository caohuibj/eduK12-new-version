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
import { freezeCognitiveAbilityBinding, type CognitiveAbilityBinding, type CognitiveAbilityGuardianConsent, type CognitiveAbilitySchoolParticipation, type FrozenCognitiveAbilityBinding } from '../contract/freeze'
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
import {
  lockCognitiveAbilityConsentLineage, readCognitiveAbilityGuardianConsent, readCognitiveAbilitySchoolParticipationProof,
  type CognitiveAbilitySchoolScope,
} from './entry-admission-guardian'
import { readCognitiveAbilitySchoolExaminerGrant } from './entry-admission-roles'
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
  if (payload.entryType !== 'TEACHER' || identity.assignmentRef !== payload.assignmentId || identity.subjectUserId !== payload.subjectId
    || identity.respondentUserId !== payload.subjectId) return noConsent()
  const repository = createSqlRelationalAssignmentRepository(tx)
  const assignment = await repository.findById(identity.assignmentRef)
  if (!assignment || assignment.policyDomain !== 'ORGANIZATION_RUN' || !assignment.consentId
    || assignment.subjectUserId !== payload.subjectId || assignment.respondentUserId !== payload.subjectId
    || assignment.relationshipKind !== 'SELF' || assignment.perspective !== 'SELF_REPORT'
    || assignment.visibilityPolicyKey !== cognitiveAbilityTeacherConsentPolicy
    || payload.consent.version !== cognitiveAbilityTeacherConsentVersion
    || !['OPEN', 'STARTED'].includes(assignment.status) || assignment.revokedAt) return noConsent()

  const ids = [assignment.consentId, identity.consentId]
  await lockCognitiveAbilityConsentLineage(tx, ids)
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

  return { version: self.consentVersion, hash: self.consentHash, guardianHash: null }
}

async function readSchoolConsent(
  tx: Prisma.TransactionClient,
  admitted: CognitiveAbilityEducationReview,
  identity: RelationalStart,
  scope: CognitiveAbilitySchoolScope,
  examinerGrantHash: string | null,
  now: Date,
) {
  const { payload: { consent, examinerId, subjectId } } = admitted
  if (!consent.assentConsentId || subjectId !== identity.subjectUserId) return noConsent()
  if (examinerId) {
    if (!examinerGrantHash || examinerId !== identity.respondentUserId || !identity.consentId || !consent.observerConsentHash) return noConsent()
    await lockCognitiveAbilityConsentLineage(tx, [identity.consentId])
    const observer = await tx.assessmentAttemptConsent.findUnique({ where: { id: identity.consentId },
      include: { priorConsent: { select: { revokedAt: true } }, supersedingConsent: { select: { id: true } } },
    })
    // The native Run already resolved the assignment's accepted observer
    // lineage. The signed review must also name its exact accepted hash.
    if (!observer || observer.subjectUserId !== subjectId || observer.respondentUserId !== examinerId || observer.respondentType !== 'TEACHER'
      || observer.consentHash !== consent.observerConsentHash || observer.visibilityScope !== 'PRIVATE_RESPONDENT'
      || observer.consentVersion !== 'organization-run-observer-v1' || !observer.priorConsentId || !observer.acceptedAt
      || observer.acceptedAt > now || observer.revokedAt || observer.priorConsent?.revokedAt || observer.supersedingConsent) return noConsent()
  }
  const schoolParticipation: CognitiveAbilitySchoolParticipation = {
    consentId: consent.assentConsentId, consentHash: consent.hash, examinerGrantHash,
  }
  await lockCognitiveAbilityConsentLineage(tx, [consent.assentConsentId, ...(consent.guardianConsentId ? [consent.guardianConsentId] : [])])
  const self = await readCognitiveAbilitySchoolParticipationProof(tx, { ...schoolParticipation, subjectId, scope, now, role: 'SELF' })
  let guardianConsent: CognitiveAbilityGuardianConsent | undefined
  if (consent.guardianConsentId && consent.guardianHash) {
    const parental = { consentId: consent.guardianConsentId, consentHash: consent.guardianHash, subjectId, now }
    const accepted = await readCognitiveAbilitySchoolParticipationProof(tx, { ...parental, scope, role: 'PARENT' })
    if (!accepted.relationshipId) return noConsent()
    guardianConsent = await readCognitiveAbilityGuardianConsent(tx, { ...parental, self, relationshipId: accepted.relationshipId })
  }
  return { consent: { version: self.consentVersion, hash: consent.hash, guardianHash: consent.guardianHash },
    schoolParticipation, guardianConsent }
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
  if (!cognitive.some(slot => /^(ecab|enmr)_/.test(slot.testType) || slot.sessionSnapshot.cognitiveAbilityBinding)) return plan
  if (!educationStart || !identity || !recipientId
    || plan.slots.some(slot => slot.unitType !== 'COGNITIVE') || plan.flowDefinition != null) return unavailable()

  const context = { tx, compositeId: plan.compositeId, assignmentRef: identity.assignmentRef,
    subjectUserId: identity.subjectUserId, respondentUserId: identity.respondentUserId,
  }
  const entryType = readVerifiedEducationStart(educationStart, context)
  const composition = readVerifiedCompositionStart(educationStart, context)
  const differentRespondent = identity.subjectUserId !== identity.respondentUserId
  if (entryType === 'TEACHER' && differentRespondent) return unavailable()
  const assessorMode = differentRespondent ? 'EXAMINER' : 'SELF'
  const expectedVariant = entryType === 'TEACHER' ? 'TEACHER:SELF' : differentRespondent ? 'STUDENT:TEACHER_REPORT' : 'STUDENT:SELF'
  const origin = composition?.binding.origin
  if (!origin || origin.entry !== entryType || origin.variantKey !== expectedVariant || origin.ownerUserId !== recipientId) return unavailable()

  const envelopes = await tx.$queryRaw<Array<{ organizationId: string; executionId: string }>>`SELECT e.organization_id AS "organizationId", e.id AS "executionId"
    FROM assessment_run_executions e JOIN assessment_runs r ON r.id=e.run_id AND r.organization_id=e.organization_id
    WHERE e.relational_assignment_id=${identity.assignmentRef} AND r.status='PUBLISHED'
      AND e.status IN ('ASSIGNED','STARTED') FOR SHARE OF r,e`
  if (envelopes.length !== 1 || envelopes[0].organizationId !== origin.organizationId) return unavailable()
  const scope = { entryType, organizationId: envelopes[0].organizationId, recipientId, compositeId: plan.compositeId,
    assignmentId: identity.assignmentRef, subjectId: identity.subjectUserId,
    ...(differentRespondent ? { examinerId: identity.respondentUserId } : {}),
  }
  const admitted = await loadCognitiveAbilityEducationReview(scope, now)
  if (!admitted) return unavailable()
  const review = admitted.payload
  if (review.selection.variant === 'high_range' && review.purpose !== 'CONTROLLED_RESEARCH') return unavailable()
  if (review.slots.length !== cognitive.length || !cognitive.every(slot => controlledTask(slot))) return unavailable()
  const examinerGrantHash = scope.examinerId ? await readCognitiveAbilitySchoolExaminerGrant(tx, { organizationId: scope.organizationId, assignmentId: scope.assignmentId, subjectId: scope.subjectId, examinerId: scope.examinerId }) : null
  if (assessorMode === 'EXAMINER' && !examinerGrantHash) return unavailable()
  const authority = entryType === 'SCHOOL'
    ? await readSchoolConsent(tx, admitted, identity, { organizationId: scope.organizationId, executionId: envelopes[0].executionId,
      assignmentId: scope.assignmentId, respondentId: identity.respondentUserId }, examinerGrantHash, now)
    : { consent: await readCognitiveAbilityEducationConsent(tx, admitted, identity, now), schoolParticipation: undefined, guardianConsent: undefined }
  const { consent, schoolParticipation, guardianConsent } = authority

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
      optionsPermutation: release.optionsPermutation, assessorMode, deviceMode: review.deviceMode, locale: review.locale,
      consentVersion: consent.version, ...(guardianConsent ? { guardianConsent } : {}),
      ...(schoolParticipation ? { schoolParticipation } : {}),
      ...(release.letterLiteracyEvidenceSha256 ? { letterLiteracyEvidenceSha256: release.letterLiteracyEvidenceSha256 } : {}),
      permissionHash: selectedBinding.bindingHash,
    }
    const admission: CognitiveAbilityAdmissionEvidence = {
      sourceStatus: 'PUBLISHED', entryType, assignedConfigIdentity: binding.assignedConfigIdentity,
      protocolVersion: binding.protocolVersion, entryPolicy: policy, grantHash: selectedBinding.bindingHash,
      consent, examinerGrantHash, reviewedReleaseHash: admitted.reviewHash, rights, allowedDeviceModes: [review.deviceMode], allowedAssessorModes: [assessorMode],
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
