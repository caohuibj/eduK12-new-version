import type { Prisma } from '@prisma/client'
import { afterEach, expect, it, vi } from 'vitest'
import type { AuthenticatedPrincipal } from '../../types'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import * as content from '../../modules/measurement-content/content-authority.repository'
import * as org from '../../modules/organization/educationProductAccess'
import * as authority from '../../modules/student-development/reports/authority'
import { developmentReportV1 } from '../../modules/student-development/reports/report-content'
import * as results from '../../modules/student-development/reports/source'
import * as work from '../../modules/student-development/reports/reviewed-work'
import { readSchoolDevelopmentReport, recordDevelopmentReportShare } from '../../modules/student-development/reports/service'
import type { DevelopmentReportMetric, DevelopmentReportUnit } from '../../modules/student-development/reports/projection'

afterEach(() => vi.restoreAllMocks())

it('shares only a reviewed work summary with its own student, rechecking the exact approved evidence and grant on each read', async () => {
  const scope = { planKey: 'G_D_MATH', version: '1.0.0', role: 'school_proctor', band: 'G46', subject: 'general' } as const
  const ids = { organizationId: 'school', executionId: 'exec', attemptId: 'attempt', attemptEpoch: 1, publicationHash: 'publication',
    subjectUserId: 'student', respondentUserId: 'proctor', scope, report: developmentReportV1 }
  const student = { role: 'STUDENT', accountDomain: 'SCHOOL', userId: 'student' } as AuthenticatedPrincipal
  const counselor = { ...student, role: 'TEACHER', userId: 'counselor' } as AuthenticatedPrincipal
  const unit: DevelopmentReportUnit = { slot: 'slot_2', tool: 'G05', title: '合成作品', phase: 'domain', form: 'A',
    sourceRole: 'school_proctor', required: true, exactVersion: 'fixture', quality: 'OK', summary: ['已审核的反馈'],
    metrics: [{ metricId: 'mathItem1', value: 3, evidenceIds: ['frozen-artifact-a'] } as DevelopmentReportMetric] }
  const result = { scope, report: developmentReportV1, date: '2026-11-30', title: '合成专项', units: [unit] }
  const receipt = vi.fn()
  const execute = vi.fn()
  const tx = { organizationGovernanceAudit: { findFirst: receipt }, $executeRaw: execute,
    $queryRaw: async (sql: TemplateStringsArray) => sql.join('').includes('organization_counselor_client_relationships') ? [{ allowed: true }] : [] } as unknown as Prisma.TransactionClient
  vi.spyOn(authority, 'identifyDevelopmentExecution').mockResolvedValue(ids as Awaited<ReturnType<typeof authority.identifyDevelopmentExecution>>)
  vi.spyOn(authority, 'assureDevelopmentReportConsents').mockResolvedValue(null)
  vi.spyOn(results, 'readDevelopmentFinal').mockResolvedValue({ meta: {} } as Awaited<ReturnType<typeof results.readDevelopmentFinal>>)
  const reviewed = vi.spyOn(work, 'reviewedDevelopmentReport').mockResolvedValue(result)
  vi.spyOn(org, 'resolveEducationProductMemberScope').mockResolvedValue({ membershipId: 'staff' } as NonNullable<Awaited<ReturnType<typeof org.resolveEducationProductMemberScope>>>)
  const checkGrant = vi.spyOn(content, 'assertContentAuthority').mockResolvedValue({ grantId: 'grant', version: 1 })
  const share = { ...ids, audience: 'STUDENT' as const, viewerId: 'student', approvalRef: 'approved', contentGrantId: 'grant', decision: 'APPROVE' as const }
  await expect(recordDevelopmentReportShare(tx, counselor, { ...share, viewerId: 'other' }, true)).rejects.toThrow('REPORT_RESTRICTED')
  reviewed.mockResolvedValueOnce({ ...result, units: [{ ...unit, quality: 'PENDING_REVIEW' }] })
  await expect(recordDevelopmentReportShare(tx, counselor, share, true)).rejects.toThrow('REPORT_RESTRICTED')
  expect(execute).not.toHaveBeenCalled()
  await recordDevelopmentReportShare(tx, counselor, share, true)
  const payload = JSON.parse(execute.mock.calls[0].at(-1))
  expect(payload.workSummaryHash).toBe(canonicalHash([unit]))
  receipt.mockResolvedValueOnce(null)
  await expect(readSchoolDevelopmentReport(tx, student, ids)).rejects.toThrow('REPORT_RESTRICTED')
  receipt.mockResolvedValue({ action: 'STUDENT_DEVELOPMENT_SHARE_APPROVED', actorUserId: 'counselor', payload })
  const report = await readSchoolDevelopmentReport(tx, student, ids)
  expect(report?.units[0].summary).toEqual(['已审核的反馈'])
  expect(JSON.stringify(report)).not.toContain('frozen-artifact')
  reviewed.mockResolvedValueOnce({ ...result, units: [{ ...unit, metrics: [{ ...unit.metrics[0], evidenceIds: ['superseding-artifact'] }] }] })
  await expect(readSchoolDevelopmentReport(tx, student, ids)).rejects.toThrow('REPORT_RESTRICTED')
  checkGrant.mockRejectedValueOnce(new Error('grant withdrawn'))
  await expect(readSchoolDevelopmentReport(tx, student, ids)).rejects.toThrow('grant withdrawn')
  receipt.mockResolvedValueOnce({ action: 'STUDENT_DEVELOPMENT_SHARE_REVOKED', payload })
  await expect(readSchoolDevelopmentReport(tx, student, ids)).rejects.toThrow('REPORT_RESTRICTED')
})
