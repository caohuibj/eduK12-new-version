import { canonicalHash } from '../../assessment-runtime/canonical'
import { developmentReportIdentity } from '../reports/report-content'
import { studentDevelopmentManifestHash, type StudentDevelopmentPlan, type StudentDevelopmentSelection } from '../plans'

const formalChecks = [
  { check: 'RIGHTS', blocker: 'CONTENT_RIGHTS_REVIEW_REQUIRED' },
  { check: 'SCIENCE', blocker: 'NOT_VALIDATED' },
  { check: 'AGE_DEVICE', blocker: 'AGE_DEVICE_REVIEW_REQUIRED' },
  { check: 'POLICY_ETHICS', blocker: 'SCHOOL_POLICY_ETHICS_REVIEW_REQUIRED' },
  { check: 'DISCLOSURE', blocker: 'AUDIENCE_DISCLOSURE_REVIEW_REQUIRED' },
  { check: 'SUPPORT_RESPONSE', blocker: 'SUPPORT_RESPONSE_REVIEW_REQUIRED' },
] as const

/** Review the exact design scope. The live case/authorization checks stay in
 * the existing product paths. This digest identifies what a reviewer sees,
 * without becoming a publication id, approval, or live student assignment. */
export function developmentReleaseReview(input: {
  plan: StudentDevelopmentPlan
  selection: StudentDevelopmentSelection
  slots: ReadonlyArray<{ slotKey: string; material?: { identity: unknown; configurations?: readonly unknown[] } }>
}) {
  const { plan, selection, slots } = input
  const hasRehearsalMaterials = plan.maturity === 'DRAFT_PILOT' && slots.length > 0 && slots.every(slot => slot.material)
  return {
    formalState: 'HOLD' as const,
    entry: plan.defaultEntry,
    scopeDigest: canonicalHash({
      declarationHash: studentDevelopmentManifestHash,
      selection, purpose: plan.purpose, entry: plan.defaultEntry, slots, report: developmentReportIdentity,
    }),
    checks: [
      {
        check: 'TECHNICAL',
        status: hasRehearsalMaterials ? 'REHEARSAL_ONLY' : 'HOLD',
        blocker: hasRehearsalMaterials ? 'PILOT_ONLY' : 'EXACT_RELEASE_UNAVAILABLE',
      },
      ...formalChecks.map(check => ({ ...check, status: 'REVIEW_REQUIRED' })),
    ],
  }
}
