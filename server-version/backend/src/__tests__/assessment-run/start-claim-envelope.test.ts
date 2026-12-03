import { describe, expect, it, vi } from 'vitest'
import { lockExecutionEnvelope } from '../../modules/assessment-run/startClaim'

const lockedRow = {
  organizationId: 'org-1',
  runId: 'run-1',
  runtimeBindingKind: null,
  runtimeBindingRef: null,
  respondentUserId: 'user-1',
  scientificFrozenAt: new Date('2026-01-01T00:00:00.000Z'),
}

const shareThenLock = (tx: { $queryRaw: ReturnType<typeof vi.fn> }, row = lockedRow) => {
  tx.$queryRaw
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([row])
}

describe('lockExecutionEnvelope known identity', () => {
  it('skips the unlocked identity SELECT when the caller already holds org/run', async () => {
    const tx = { $queryRaw: vi.fn() } as any
    shareThenLock(tx)
    const row = await lockExecutionEnvelope(tx, 'exec-1', { organizationId: 'org-1', runId: 'run-1' })
    expect(tx.$queryRaw).toHaveBeenCalledTimes(4)
    const fenceSql = tx.$queryRaw.mock.calls[0][0].join('?')
    expect(fenceSql).toMatch(/WITH locked_org AS MATERIALIZED[\s\S]*FOR SHARE[\s\S]*CROSS JOIN LATERAL[\s\S]*o\."id"[\s\S]*FOR SHARE OF r/)
    const teacherFenceSql = tx.$queryRaw.mock.calls[2][0].join('?')
    expect(teacherFenceSql).toMatch(/WITH locked_events AS MATERIALIZED[\s\S]*FOR SHARE OF event[\s\S]*LEFT JOIN LATERAL[\s\S]*FOR SHARE OF entitlement/)
    const lockSql = tx.$queryRaw.mock.calls[3][0].join('?')
    expect(lockSql).toMatch(/WITH target_exec AS MATERIALIZED \([\s\S]*WHERE e\."id" = \?[\s\S]*FOR UPDATE OF e[\s\S]*\)\s+SELECT/)
    expect(row.scientificFrozenAt).toEqual(lockedRow.scientificFrozenAt)
  })

  it('still reads identity when the caller has none', async () => {
    const tx = { $queryRaw: vi.fn() } as any
    tx.$queryRaw.mockResolvedValueOnce([{ organizationId: 'org-1', runId: 'run-1' }])
    shareThenLock(tx)
    await lockExecutionEnvelope(tx, 'exec-1')
    expect(tx.$queryRaw).toHaveBeenCalledTimes(5)
  })

  it('fails closed when the locked execution identity diverges from the caller-held one', async () => {
    const tx = { $queryRaw: vi.fn() } as any
    shareThenLock(tx, { ...lockedRow, runId: 'run-other' })
    await expect(lockExecutionEnvelope(tx, 'exec-1', { organizationId: 'org-1', runId: 'run-1' }))
      .rejects.toMatchObject({ code: 'RUN_START_ENVELOPE_IDENTITY', statusCode: 500 })
  })

  it('skips irrelevant cross-product FOR SHARE queries when link flags are false', async () => {
    const schoolTx = { $queryRaw: vi.fn() } as any
    schoolTx.$queryRaw
      .mockResolvedValueOnce([{ organizationId: 'org-1', runId: 'run-1', hasCampusActivity: true, hasHuiteacherLink: false }])
      .mockResolvedValueOnce([]) // ordered org + Run FOR SHARE
      .mockResolvedValueOnce([]) // campus_activities FOR SHARE
      .mockResolvedValueOnce([lockedRow]) // execution FOR UPDATE
    const schoolRow = await lockExecutionEnvelope(schoolTx, 'exec-school')
    expect(schoolTx.$queryRaw).toHaveBeenCalledTimes(4)
    expect(schoolRow).toMatchObject({ hasCampusActivity: true, hasHuiteacherLink: false })

    const teacherTx = { $queryRaw: vi.fn() } as any
    teacherTx.$queryRaw
      .mockResolvedValueOnce([{ organizationId: 'org-1', runId: 'run-1', hasCampusActivity: false, hasHuiteacherLink: true }])
      .mockResolvedValueOnce([]) // ordered org + Run FOR SHARE
      .mockResolvedValueOnce([]) // ordered huiteacher_evaluation_events + education_product_entitlements FOR SHARE
      .mockResolvedValueOnce([lockedRow]) // execution FOR UPDATE
    const teacherRow = await lockExecutionEnvelope(teacherTx, 'exec-teacher')
    expect(teacherTx.$queryRaw).toHaveBeenCalledTimes(4)
    expect(teacherRow).toMatchObject({ hasCampusActivity: false, hasHuiteacherLink: true })
  })

  it('derives authoritative link flags inside the FOR SHARE run query when caller passes only org and run', async () => {
    const tx = { $queryRaw: vi.fn() } as any
    tx.$queryRaw
      .mockResolvedValueOnce([{ id: 'run-1', hasCampusActivity: true, hasHuiteacherLink: false }]) // run FOR SHARE + live EXISTS flags
      .mockResolvedValueOnce([]) // campus_activities FOR SHARE
      .mockResolvedValueOnce([lockedRow]) // execution FOR UPDATE
    const row = await lockExecutionEnvelope(tx, 'exec-school', { organizationId: 'org-1', runId: 'run-1' })
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3)
    expect(row).toMatchObject({ hasCampusActivity: true, hasHuiteacherLink: false })
  })
})
