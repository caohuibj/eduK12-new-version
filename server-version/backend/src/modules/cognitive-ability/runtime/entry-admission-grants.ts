import type { Prisma } from '@prisma/client'
import { assertCognitiveAssignmentFreeze } from '../../assessment-authorization/cognitive-profile-assignment'
import { readApprovedCognitiveProfileArtifact } from '../../assessment-authorization/cognitive-profile-approved-source'
import { readEducationCognitiveProfilePin } from '../../assessment-authorization/education-cognitive-profile-binding'
import { cognitiveProfilePolicyIdentity } from '../../assessment-authorization/cognitive-profile-source'
import type { CognitiveProfileArtifact } from '../../assessment-authorization/cognitive-profile-artifact'
import type { SelectedConfigurationBinding } from '../../assessment-authorization/selected-configuration'
import { selectedConfigurationPointer } from '../../assessment-authorization/standard-configuration-binding'
import { loadPinnedTrainingCognitiveProfile, readTrainingCognitiveTaskBinding } from '../../assessment-authorization/training-cognitive-profile-use'
import { assertToolEntryPolicy, type ToolPolicy } from '../../assessment-governance/tool-entry-policy'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { authorizePrivateTool } from '../../education-tools/private-tool.access'
import { readEducationPublicUse } from '../../education-tools/public-source.catalog'
import { educationPublicSourceKey } from '../../education-tools/public-source.identity'
import { CognitiveAbilityAdmissionError } from '../contract/admission'

export type CognitiveAbilityCurrentGrant = {
  artifact: CognitiveProfileArtifact
  selectedBinding: SelectedConfigurationBinding
  policy: ToolPolicy
}

type NativeAssignment = Parameters<typeof assertCognitiveAssignmentFreeze>[0] & {
  configId: string
  createdBy: string | null
  courseSnapshot?: unknown
}

const unavailable = (): never => { throw new CognitiveAbilityAdmissionError('ENTRY_UNAVAILABLE') }

/** Read the exact original use from the frozen native assignment. In an
 * education Run, the assignment author is the grant recipient and the Run's
 * current actor/subject checks are performed separately by the START service.
 * The organization comes from that locked Run, never from the config pin.
 */
export async function readCognitiveAbilityEducationGrant(tx: Prisma.TransactionClient, input: {
  entry: 'SCHOOL' | 'TEACHER'
  organizationId: string
  assignment: NativeAssignment
}): Promise<CognitiveAbilityCurrentGrant> {
  const { entry, organizationId, assignment } = input
  const pin = readEducationCognitiveProfilePin(assignment.courseSnapshot)
  const author = assignment.createdBy
  if (!pin || !author || pin.product !== entry || pin.organizationId !== organizationId
    || pin.configId !== assignment.configId || !assignment.profile) return unavailable()

  const context = { entry, organizationId, principal: { userId: author, accountDomain: 'SCHOOL' as const } }
  await authorizePrivateTool(tx, context, { kind: 'COMPOSITION' })
  const key = educationPublicSourceKey({ kind: 'COGNITIVE_PROFILE', id: pin.configId, hash: pin.artifactHash })
  const grants = await readEducationPublicUse(tx, context, [key], true, new Map([[key, [pin.selectedBinding]]]), true)
  const grant = grants.get(key)
  const selectedBinding = grant?.selectedBinding
  if (!grant || !selectedBinding || grant.grantId !== pin.selectedBinding.authorizationId
    || grant.grantVersion !== pin.selectedBinding.authorizationRevision
    || canonicalHash(selectedConfigurationPointer(selectedBinding)) !== canonicalHash(pin.selectedBinding)) return unavailable()

  const approved = await readApprovedCognitiveProfileArtifact(tx, assignment.configId, assignment.profile, pin.artifactHash, entry)
  const configuration = selectedBinding.binding.configuration
  if (configuration.kind !== 'COGNITIVE_PROFILE'
    || canonicalHash(configuration) !== canonicalHash(approved.artifact.identity)) return unavailable()
  assertCognitiveAssignmentFreeze(assignment, approved.artifact)
  return { ...approved, selectedBinding }
}

/** The exact Training assignment pin is checked at NEW START. Experience
 * admission still needs its own isolated demonstration and consent scope.
 */
export async function readCognitiveAbilityTrainingGrant(tx: Prisma.TransactionClient, assignment: NativeAssignment): Promise<CognitiveAbilityCurrentGrant> {
  const pin = readTrainingCognitiveTaskBinding(assignment.courseSnapshot)
  if (!pin || !assignment.createdBy) return unavailable()
  const { artifact, selectedBinding } = await loadPinnedTrainingCognitiveProfile(
    tx, pin, { userId: assignment.createdBy, configId: assignment.configId }, true,
  )
  assertCognitiveAssignmentFreeze(assignment, artifact)
  const policy = await assertToolEntryPolicy(
    tx, cognitiveProfilePolicyIdentity(assignment.configId, artifact.identity.profile, pin.artifactHash), 'TRAINING',
  )
  return { artifact, selectedBinding, policy }
}

/** Use the immutable publication's exact grant, project owner and issuer.
 * The returned authority is for research source use, not participant consent.
 */
export async function readCognitiveAbilitySurveyGrant(tx: Prisma.TransactionClient, input: {
  projectId: string
  sourceProvenance: Record<string, unknown>
  collection?: { waveId: string; publicationId: string }
}): Promise<CognitiveAbilityCurrentGrant> {
  const [{ assertSurveyStandardUseAuthority, readFrozenSurveyStandardUses, readSurveyStandardUse },
    { isSurveyCognitiveProfileRef, parseSurveyCognitiveProfileRef }] = await Promise.all([
    import('../../assessment-authorization/survey-standard-use'),
    import('../../survey/cognitive-profile.source'),
  ])
  const { rows } = await readFrozenSurveyStandardUses(tx, input.projectId, [{ sourceProvenance: input.sourceProvenance }])
  if (rows.length !== 1 || !isSurveyCognitiveProfileRef(rows[0].snapshot.ref)) return unavailable()
  const selectedBinding = readSurveyStandardUse(rows[0])
  const pointer = parseSurveyCognitiveProfileRef(rows[0].snapshot.ref)
  if (!selectedBinding || selectedBinding.binding.configuration.kind !== 'COGNITIVE_PROFILE' || pointer.profile !== 'research') return unavailable()
  await assertSurveyStandardUseAuthority(tx, rows, input.collection)
  const approved = await readApprovedCognitiveProfileArtifact(tx, pointer.configId, pointer.profile, pointer.artifactHash, 'SURVEY')
  if (canonicalHash(selectedBinding.binding.configuration) !== canonicalHash(approved.artifact.identity)) return unavailable()
  return { ...approved, selectedBinding }
}
