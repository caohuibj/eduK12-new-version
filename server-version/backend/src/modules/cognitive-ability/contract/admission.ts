import type { CognitiveConfigStatus } from '@prisma/client'
import { canonicalHash } from '../../assessment-runtime/canonical'
import type { ToolPolicy } from '../../assessment-governance/tool-entry-policy'
import { cognitiveAbilityDigest, type CognitiveAbilityBinding } from './freeze'
import { hasCognitiveAbilityRights, type CognitiveAbilityRightsApproval, type CognitiveAbilityUse } from './rights'

/** The entry adapter resolves current use, consent and role authority via its
 * existing services. Keep this type out of request schemas and public DTOs.
 */
export type CognitiveAbilityAdmissionEvidence = {
  sourceStatus: CognitiveConfigStatus
  entryPolicy: Pick<ToolPolicy, 'decision' | 'paused' | 'version'>
  entryType: CognitiveAbilityBinding['entryType']
  assignedConfigIdentity: CognitiveAbilityBinding['assignedConfigIdentity']
  protocolVersion: CognitiveAbilityBinding['protocolVersion']
  allowedDeviceModes: readonly CognitiveAbilityBinding['deviceMode'][]
  allowedAssessorModes: readonly CognitiveAbilityBinding['assessorMode'][]
  grantHash: string | null
  consent: { version: string; hash: string; guardianHash: string | null } | null
  examinerGrantHash: string | null
  reviewedReleaseHash?: string
  rights: CognitiveAbilityRightsApproval | null
}

export function cognitiveAbilityPermissionDigest(
  binding: Pick<CognitiveAbilityBinding, 'assignedConfigIdentity' | 'entryType' | 'assessorMode' | 'consentVersion'>,
  use: CognitiveAbilityUse,
  evidence: CognitiveAbilityAdmissionEvidence,
): string {
  return canonicalHash({
    assignedConfigIdentity: binding.assignedConfigIdentity,
    entryType: binding.entryType,
    assessorMode: binding.assessorMode,
    consentVersion: binding.consentVersion,
    use,
    entryPolicyVersion: evidence.entryPolicy.version,
    grantHash: evidence.grantHash,
    consent: evidence.consent,
    examinerGrantHash: evidence.examinerGrantHash,
    ...(evidence.reviewedReleaseHash ? { reviewedReleaseHash: evidence.reviewedReleaseHash } : {}),
  })
}

type CognitiveAbilityAdmissionFailure =
  | 'CONFIGURATION_UNAVAILABLE'
  | 'ENTRY_UNAVAILABLE'
  | 'CONSENT_REQUIRED'
  | 'ADMINISTRATION_UNAVAILABLE'
  | 'RIGHTS_UNAVAILABLE'
  | 'PERMISSION_CHANGED'

export class CognitiveAbilityAdmissionError extends Error {
  constructor(readonly code: CognitiveAbilityAdmissionFailure) {
    super(code)
    this.name = 'CognitiveAbilityAdmissionError'
  }
}

function deny(code: CognitiveAbilityAdmissionFailure): never {
  throw new CognitiveAbilityAdmissionError(code)
}

function isDigest(value: unknown): value is string {
  return cognitiveAbilityDigest.safeParse(value).success
}

/** Additional product rules following the native exact config, grant, and
 * policy checks. Existing in-flight attempts read their snapshots directly.
 */
export function assertCognitiveAbilityAdmission(input: {
  binding: CognitiveAbilityBinding
  use: CognitiveAbilityUse
  evidence: CognitiveAbilityAdmissionEvidence
  now: Date
}): void {
  const { binding, use, evidence, now } = input
  if (evidence.sourceStatus !== 'PUBLISHED'
    || canonicalHash(evidence.assignedConfigIdentity) !== canonicalHash(binding.assignedConfigIdentity)
    || canonicalHash(evidence.protocolVersion) !== canonicalHash(binding.protocolVersion)) {
    deny('CONFIGURATION_UNAVAILABLE')
  }
  if (evidence.entryType !== binding.entryType || evidence.entryPolicy.decision !== 'APPROVED'
    || evidence.entryPolicy.paused || !Number.isSafeInteger(evidence.entryPolicy.version) || evidence.entryPolicy.version < 1
    || !isDigest(evidence.grantHash)) {
    deny('ENTRY_UNAVAILABLE')
  }
  const { entryType, assessorMode, assignedConfigIdentity, taskId, ageBand, deviceMode } = binding
  const demo = use === 'TRAINING_DEMO'
  const research = use === 'CONTROLLED_RESEARCH'
  const minor = ['A0', 'A1', 'A2', 'A3', 'A4'].includes(ageBand)
  if ((entryType === 'TRAINING') !== demo
    || (assessorMode === 'DEMONSTRATION') !== demo
    || (assignedConfigIdentity.profile === 'experience') !== demo
    || (entryType === 'SURVEY' && (!research || assessorMode !== 'SELF'))
    || (entryType === 'TEACHER' && minor)
    || (research && assignedConfigIdentity.profile !== 'research')
    || (!demo && !research && assignedConfigIdentity.profile !== 'standard')
    || ((taskId === 'R02' || taskId === 'R03') && !research)) {
    deny('ENTRY_UNAVAILABLE')
  }
  const consent = evidence.consent
  if (!consent || consent.version !== binding.consentVersion || !isDigest(consent.hash)
    || (minor && !demo && !isDigest(consent.guardianHash))) {
    deny('CONSENT_REQUIRED')
  }
  if (!evidence.allowedDeviceModes.includes(deviceMode) || !evidence.allowedAssessorModes.includes(assessorMode)
    || (ageBand === 'A0' && !demo && assessorMode !== 'EXAMINER')
    || (assessorMode === 'EXAMINER' && !isDigest(evidence.examinerGrantHash))
    || (deviceMode === 'PHONE' && !research && !demo && ['T05', 'T19', 'T20', 'T21', 'T22', 'T23'].includes(taskId))) {
    deny('ADMINISTRATION_UNAVAILABLE')
  }
  if (!hasCognitiveAbilityRights({ binding, use, rights: evidence.rights, now })) {
    deny('RIGHTS_UNAVAILABLE')
  }
  if (cognitiveAbilityPermissionDigest(binding, use, evidence) !== binding.permissionHash) {
    deny('PERMISSION_CHANGED')
  }
}
