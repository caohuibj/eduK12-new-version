import { beforeEach, expect, it, vi } from 'vitest'
import type { AuthenticatedPrincipal } from '../../types'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { CognitiveAbilityAdmissionError } from '../../modules/cognitive-ability/contract/admission'
import { listCampusCognitiveAbilityProfessionalReports, readCampusCognitiveAbilityParentReport, readCampusCognitiveAbilityProfessionalReport } from '../../modules/cognitive-ability/report/school-report'

const store = vi.hoisted(() => ({
  tx: { $queryRaw: vi.fn(), organizationGovernanceAudit: { create: vi.fn() } },
  counselorContext: vi.fn(), checkCounselor: vi.fn(), consent: vi.fn(), loadPlan: vi.fn(), nativeFinal: vi.fn(), parentReport: vi.fn(),
}))
vi.mock('../../config/database', () => ({ prisma: { $transaction: (fn: (tx: typeof store.tx) => unknown) => fn(store.tx) } }))
vi.mock('../../modules/assessment-run/currentPopulationAuthority', () => ({
  currentRunPopulationAuthoritySql: () => { return 'shared current School Run authority' },
}))
vi.mock('../../modules/assessment-runtime/composite-publication-plan', () => ({ loadCompositePublicationPlan: store.loadPlan }))
vi.mock('../../modules/assessment-runtime/public-templates', () => ({ publicTemplatesForDatabase: vi.fn() }))
vi.mock('../../modules/cognitive-ability/report/native-final', () => ({ readCognitiveAbilityNativeFinalReport: store.nativeFinal }))
vi.mock('../../modules/cognitive-ability/reasoning/review.service', () => ({ deriveReasoningReviewOutcome: vi.fn() }))
vi.mock('../../modules/reporting/protectedFeedback', () => ({
  assertProtectedFeedbackManagerAccess: store.checkCounselor,
  resolveProtectedFeedbackManagerContext: store.counselorContext,
}))
vi.mock('../../modules/cognitive-ability/runtime/entry-admission-guardian', () => ({
  assertCognitiveAbilityEducationGuardianCurrent: store.consent,
}))
vi.mock('../../modules/campus/studentReference', () => ({ campusStudentReference: () => '林-AB12CD34EF56' }))
vi.mock('../../modules/parent-portal/service', () => ({ parentPortalService: { readReport: store.parentReport } }))

const staff = { userId: 'counselor', accountDomain: 'SCHOOL', role: 'TEACHER' } as unknown as AuthenticatedPrincipal
const parent = { userId: 'parent', accountDomain: 'SCHOOL', role: 'PARENT' } as unknown as AuthenticatedPrincipal
const scope = { organizationId: 'campus', executionId: 'execution' }
const hidden = { statusCode: 404 }
const none = { mode: 'NONE', metricKeys: [], longitudinalMetricKeys: [] }
const policy = { resultDisclosure: { schemaVersion: 1, policyKey: 'ability-trial-feedback', minimumRespondents: null, audiences: {
  RESPONDENT: none, SUBJECT: none, TEACHER: none, PARENT: none, ORGANIZATION: none, RESEARCH: none,
  PROFESSIONAL: { ...none, mode: 'INDIVIDUAL_SUMMARY', metricKeys: ['cognitive:ecab:correct', 'cognitive:ecab:valid'] },
} } }
const current = { attemptId: 'attempt', attemptEpoch: 1, subjectUserId: 'verified-child', respondentUserId: 'verified-child',
  executionId: scope.executionId, assignmentId: 'accepted-assignment', mode: 'SELF', consentId: 'live-consent',
  completedAt: new Date('2026-11-29T00:00:00Z'), publicationHash: 'a'.repeat(64),
  consentVersion: '1', policy, policyHash: canonicalHash(policy) }
const plan = { slots: [
  { slotKey: 'cognitive:ecab', unitType: 'COGNITIVE', sessionSnapshot:{cognitiveAbilityBinding:{entryType:'SCHOOL', assessorMode:'SELF', productId:'ECAB', consentVersion:'1'}} },
  { slotKey: 'cognitive:other', unitType: 'COGNITIVE', sessionSnapshot:{cognitiveAbilityBinding:{entryType:'SCHOOL', assessorMode:'SELF', productId:'ECAB', consentVersion:'1'}} },
] }

beforeEach(() => {
  vi.resetAllMocks()
  store.counselorContext.mockResolvedValue({ productDomain: 'SCHOOL', membershipId: 'counselor-membership' })
  store.checkCounselor.mockResolvedValue(undefined)
  store.consent.mockResolvedValue(undefined)
  store.loadPlan.mockResolvedValue(plan)
  store.nativeFinal.mockResolvedValue({ aud: 'authorized professional output' })
})

it('requires exact school, self execution and counselor role and only passes explicit metric slots', async () => {
  store.tx.$queryRaw.mockResolvedValueOnce([current]).mockResolvedValueOnce([current])
  const report = await readCampusCognitiveAbilityProfessionalReport(staff, scope)
  expect(report).toEqual({ aud: 'authorized professional output' })
  expect(store.checkCounselor).toHaveBeenCalledTimes(2)
  expect(store.checkCounselor).toHaveBeenCalledWith(expect.objectContaining({ subjectUserId: 'verified-child', organizationId: 'campus' }))
  expect(store.nativeFinal).toHaveBeenCalledWith(store.tx, {
    plan, deriveReview: expect.any(Function), authorization: { attemptId: 'attempt', attemptEpoch: 1, organizationId: 'campus', audience: 'professional',
      permittedSlotKeys: new Set(['cognitive:ecab']),
      permittedMetricsBySlot: new Map([['cognitive:ecab', new Set(['correct', 'valid'])]]) },
  })
  const sql = store.tx.$queryRaw.mock.calls[0][1].sql
  expect(sql).toContain("assignment.relationship_kind='SELF'")
  expect(sql).toContain("assignment.perspective='OBSERVER_REPORT'")
  expect(sql).toContain("respondent.actor_role='TEACHER'")
  expect(sql).toContain("counselor.counselor_membership_id")
  expect(sql).toContain("consent.prior_consent_id=root.id")
  expect(sql).toContain("consent.revoked_at IS NULL")
  expect(sql).toContain('successor.prior_consent_id=consent.id')
  expect(sql).toContain('REPORT_MEMBER_READ')
  expect(store.tx.organizationGovernanceAudit.create).toHaveBeenCalledTimes(1)
  expect(store.consent).toHaveBeenCalledTimes(2)
  expect(store.consent).toHaveBeenCalledWith(store.tx, {
    plan, subjectId: 'verified-child', consentId: 'live-consent',
    schoolScope: { ...scope, assignmentId: 'accepted-assignment', respondentId: 'verified-child' },
  })
})

it.each(['foreign tenant', 'blocked source', 'revoked consent'])('hides a %s before reading facts', async () => {
  store.tx.$queryRaw.mockResolvedValueOnce([])
  await expect(readCampusCognitiveAbilityProfessionalReport(staff, scope)).rejects.toMatchObject(hidden)
  expect(store.nativeFinal).not.toHaveBeenCalled()
  expect(store.tx.organizationGovernanceAudit.create).not.toHaveBeenCalled()
})

it('discards the result if the counselor relationship changes during the read', async () => {
  store.tx.$queryRaw.mockResolvedValueOnce([current]).mockResolvedValueOnce([current])
  store.checkCounselor.mockResolvedValueOnce(undefined).mockRejectedValueOnce(Object.assign(new Error('scope revoked'), hidden))
  await expect(readCampusCognitiveAbilityProfessionalReport(staff, scope)).rejects.toMatchObject(hidden)
  expect(store.nativeFinal).toHaveBeenCalledTimes(1)
  expect(store.tx.organizationGovernanceAudit.create).not.toHaveBeenCalled()
})

it('discovers only completed native executions with frozen and current disclosure authority', async () => {
  const revoked = { ...current, executionId: 'revoked', assignmentId: 'withdrawn-assignment' }
  const unrelated = { ...current, executionId: 'unrelated', publicationHash: 'b'.repeat(64) }
  store.tx.$queryRaw.mockResolvedValueOnce([current, revoked, unrelated])
  store.loadPlan.mockImplementation(async (hash: string) => hash === unrelated.publicationHash ? { slots: [] } : plan)
  store.consent.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new CognitiveAbilityAdmissionError('CONSENT_REQUIRED'))
  await expect(listCampusCognitiveAbilityProfessionalReports(staff, scope.organizationId)).resolves.toEqual({
    list: [{ executionId: 'execution', subjectAlias: '林-AB12CD34EF56', productId: 'ECAB', completedAt: '2026-11-29T00:00:00.000Z' }],
    hasMore: false,
  })
  const sql = store.tx.$queryRaw.mock.calls[0][1].sql
  expect(sql).toContain('counselor.counselor_membership_id')
  expect(sql).toContain('composite_attempt_finals')
  expect(sql).toContain('PROFESSIONAL,mode')
  expect(store.nativeFinal).not.toHaveBeenCalled()
  expect(store.tx.organizationGovernanceAudit.create).not.toHaveBeenCalled()
})

it('keeps an otherwise matching native report unavailable with the default professional NONE policy', async () => {
  const defaultPolicy = { resultDisclosure: { ...policy.resultDisclosure,
    audiences: { ...policy.resultDisclosure.audiences, PROFESSIONAL: none } } }
  const withheld = { ...current, policy: defaultPolicy, policyHash: canonicalHash(defaultPolicy) }
  store.tx.$queryRaw.mockResolvedValueOnce([withheld]).mockResolvedValueOnce([withheld])
  await expect(listCampusCognitiveAbilityProfessionalReports(staff, scope.organizationId)).resolves.toEqual({ list: [], hasMore: false })
  await expect(readCampusCognitiveAbilityProfessionalReport(staff, scope)).rejects.toMatchObject(hidden)
  expect(store.consent).not.toHaveBeenCalled()
  expect(store.nativeFinal).not.toHaveBeenCalled()
})

it('rechecks frozen participant, guardian and original examiner scope before reading professional facts', async () => {
  const examiner = { ...current, mode: 'EXAMINER', respondentUserId: 'assigned-examiner' }
  const examinerPlan = { slots: plan.slots.map(slot => ({ ...slot, sessionSnapshot: {
    cognitiveAbilityBinding: { ...slot.sessionSnapshot.cognitiveAbilityBinding, assessorMode: 'EXAMINER',
      consentVersion: 'cognitive-ability-school-participation-v1', schoolParticipation: { consentId: 'participant-assent' } },
  } })) }
  store.loadPlan.mockResolvedValue(examinerPlan)
  store.tx.$queryRaw.mockResolvedValueOnce([examiner])
  store.consent.mockRejectedValueOnce(new CognitiveAbilityAdmissionError('CONSENT_REQUIRED'))
  await expect(readCampusCognitiveAbilityProfessionalReport(staff, scope)).rejects.toMatchObject(hidden)
  expect(store.consent).toHaveBeenCalledWith(store.tx, {
    plan: examinerPlan, subjectId: 'verified-child', consentId: 'live-consent',
    schoolScope: { ...scope, assignmentId: 'accepted-assignment', respondentId: 'assigned-examiner' },
  })
  expect(store.nativeFinal).not.toHaveBeenCalled()
})

it('delegates the exact published parent bundle and honors revocation through the existing audited authority', async () => {
  const report = { title: '本次认知任务表现', mode: 'EDUCATIONAL_SUMMARY', summary: '记录本次任务已完成。',
    blocks: [{ title: '学习活动', text: '尝试向家人说明解题步骤。' }] }
  store.parentReport.mockResolvedValueOnce({ ...report, publishedTool: {family: 'BUNDLE', key: 'ECAB', version: '1.0.0'} })
    .mockRejectedValueOnce(Object.assign(new Error('parent grant revoked'), hidden))
    .mockRejectedValueOnce(Object.assign(new Error('unrelated child'), hidden))
  const input = { childId: 'child', artifactId: 'allowed-parent-copy' }
  await expect(readCampusCognitiveAbilityParentReport(parent, input)).resolves.toEqual({ ...report, productId: 'ECAB', referenceMode: 'none' })
  await expect(readCampusCognitiveAbilityParentReport(parent, input)).rejects.toMatchObject(hidden)
  await expect(readCampusCognitiveAbilityParentReport(parent, { ...input, childId: 'another' })).rejects.toMatchObject(hidden)
  expect(store.parentReport).toHaveBeenCalledTimes(3)
  expect(store.parentReport).toHaveBeenCalledWith(parent, input.childId, input.artifactId, ['ECAB', 'ENMR'])
  expect(store.nativeFinal).not.toHaveBeenCalled()
})
