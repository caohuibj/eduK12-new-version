import { beforeEach, expect, it, vi } from 'vitest'
import type { AuthenticatedPrincipal } from '../../types'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { readCampusCognitiveAbilityParentReport, readCampusCognitiveAbilityProfessionalReport } from '../../modules/cognitive-ability/report/school-report'

const store = vi.hoisted(() => ({
  tx: { $queryRaw: vi.fn(), organizationGovernanceAudit: { create: vi.fn() } },
  checkCounselor: vi.fn(), loadPlan: vi.fn(), nativeFinal: vi.fn(), parentSource: vi.fn(), parentReport: vi.fn(),
}))
vi.mock('../../config/database', () => ({ prisma: { $transaction: (fn: (tx: typeof store.tx) => unknown) => fn(store.tx) } }))
vi.mock('../../modules/assessment-run/currentPopulationAuthority', () => ({
  currentRunPopulationAuthoritySql: () => { return 'shared current School Run authority' },
}))
vi.mock('../../modules/assessment-runtime/composite-publication-plan', () => ({ loadCompositePublicationPlan: store.loadPlan }))
vi.mock('../../modules/assessment-runtime/public-templates', () => ({ publicTemplatesForDatabase: vi.fn() }))
vi.mock('../../modules/cognitive-ability/report/native-final', () => ({ readCognitiveAbilityNativeFinalReport: store.nativeFinal }))
vi.mock('../../modules/cognitive-ability/reasoning/review.service', () => ({ deriveReasoningReviewOutcome: vi.fn() }))
vi.mock('../../modules/reporting/protectedFeedback', () => ({ assertProtectedFeedbackManagerAccess: store.checkCounselor }))
vi.mock('../../modules/parent-portal/source', () => ({ readParentReportSource: store.parentSource }))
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
const current = { attemptId: 'attempt', attemptEpoch: 1, subjectUserId: 'verified-child', publicationHash: 'a'.repeat(64),
  consentVersion: '1', policy, policyHash: canonicalHash(policy) }
const plan = { slots: [
  { slotKey: 'cognitive:ecab', unitType: 'COGNITIVE', sessionSnapshot:{cognitiveAbilityBinding:{entryType:'SCHOOL', consentVersion:'1'}} },
  { slotKey: 'cognitive:other', unitType: 'COGNITIVE', sessionSnapshot:{cognitiveAbilityBinding:{entryType:'SCHOOL', consentVersion:'1'}} },
] }

beforeEach(() => {
  vi.resetAllMocks()
  store.checkCounselor.mockResolvedValue(undefined)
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
  const sql = String(store.tx.$queryRaw.mock.calls[0][0])
  expect(sql).toContain("assignment.relationship_kind='SELF'")
  expect(sql).toContain("consent.revoked_at IS NULL")
  expect(sql).toContain('successor.prior_consent_id=consent.id')
  expect(sql).toContain('REPORT_MEMBER_READ')
  expect(store.tx.organizationGovernanceAudit.create).toHaveBeenCalledTimes(1)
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

it('does not widen a parent publication and honors removal of the existing consent/grant', async () => {
  const projection = { toolRef: {family: 'BUNDLE', key: 'ECAB', version: '1.0.0'},
    title: '本次认知任务表现', policy: { mode: 'EDUCATIONAL_SUMMARY' }, summary: '记录本次任务已完成。',
    blocks: [{ title: '学习活动', text: '尝试向家人说明解题步骤。' }] }
  const report = { title: projection.title, mode: projection.policy.mode, summary: projection.summary, blocks: projection.blocks }
  store.parentSource.mockResolvedValue({ projection, publicationId: 'published', publicationHash: 'b'.repeat(64), subjectUserId: 'child' })
  store.parentReport.mockResolvedValueOnce(report).mockRejectedValueOnce(Object.assign(new Error('parent grant revoked'), hidden))
  const input = { childId: 'child', artifactId: 'allowed-parent-copy' }
  await expect(readCampusCognitiveAbilityParentReport(parent, input)).resolves.toEqual({ ...report, productId: 'ECAB', referenceMode: 'none' })
  await expect(readCampusCognitiveAbilityParentReport(parent, input)).rejects.toMatchObject(hidden)
  await expect(readCampusCognitiveAbilityParentReport(parent, { ...input, childId: 'another' })).rejects.toMatchObject(hidden)
  expect(store.parentReport).toHaveBeenCalledTimes(2)
  expect(store.nativeFinal).not.toHaveBeenCalled()
})
