import type { Prisma } from '@prisma/client'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { resolveEducationProductMemberScope } from '../../organization/educationProductAccess'
import { controlledMemorySpeedConfigSchema, resolveControlledMemorySpeedTask } from '../memory-speed/native-material'
import { controlledReasoningConfigSchema, resolveControlledReasoningTask } from '../reasoning/material'
import { controlledMatrixConfigSchema, resolveControlledMatrixTask } from './matrix-material'

/** Config eligibility only. The assigned School examiner and the exact pinned
 * approved profile are authorized by the delivery entry and START separately. */
export function isCognitiveAbilitySchoolExaminerConfig(config: {
  testType: string
  engineVersion: string
  scoringVersion: string
  configJson?: unknown
}) {
  const { testType, engineVersion, scoringVersion, configJson } = config
  if (resolveControlledReasoningTask(testType, engineVersion, scoringVersion)) {
    return controlledReasoningConfigSchema.safeParse(configJson).success
  }
  if (resolveControlledMatrixTask(testType, engineVersion, scoringVersion)) {
    return controlledMatrixConfigSchema.safeParse(configJson).success
  }
  if (resolveControlledMemorySpeedTask(testType, engineVersion, scoringVersion)) {
    return controlledMemorySpeedConfigSchema.safeParse(configJson).success
  }
  return false
}

export async function readCognitiveAbilitySchoolExaminerGrant(tx: Prisma.TransactionClient, input: {
  organizationId: string; assignmentId: string; subjectId: string; examinerId: string
}) {
  const { organizationId, examinerId } = input
  if (examinerId === input.subjectId) return null
  const scope = await resolveEducationProductMemberScope({
    actorUserId: examinerId, organizationId, product: 'HUISCHOOL', requiredCapability: 'PSYCHOLOGY_STAFF',
  }, tx)
  if (!scope) return null
  const [grant] = await tx.$queryRaw<Array<{ personaId: string; capabilityId: string }>>`
    SELECT p.id AS "personaId", c.id AS "capabilityId" FROM organization_memberships m
    JOIN users u ON u.id=m.user_id AND u.role='TEACHER' AND u.teacher_approved
      AND u.account_domain='SCHOOL' AND u.is_active AND NOT u.is_frozen AND NOT u.must_change_password
      AND (u.expires_at IS NULL OR u.expires_at>statement_timestamp())
    JOIN organization_persona_grants p ON p.membership_id=m.id AND p.organization_id=m.organization_id
      AND p.persona='COUNSELOR' AND p.revoked_at IS NULL
    JOIN organization_capability_grants c ON c.membership_id=m.id AND c.organization_id=m.organization_id
      AND c.capability='PSYCHOLOGY_STAFF' AND c.revoked_at IS NULL
    WHERE m.id=${scope.membershipId} AND m.organization_id=${organizationId} AND m.user_id=${examinerId}
      AND m.valid_from<=statement_timestamp() AND (m.valid_until IS NULL OR m.valid_until>statement_timestamp())
    FOR SHARE OF m,u,p,c
  `
  return grant ? canonicalHash({ ...input, membershipId: scope.membershipId, ...grant }) : null
}
