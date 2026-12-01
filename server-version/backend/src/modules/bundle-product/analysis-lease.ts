import { randomUUID } from 'node:crypto'
import { Prisma, type BundleAnalysis } from '@prisma/client'
import { prisma } from '../../config/database'
import { assessmentReportConfig } from '../../config/assessmentReports'

export const maxBundleAnalysisAttempts = 5
export type ClaimedBundleAnalysis = Pick<BundleAnalysis, 'id' | 'attemptId' | 'attemptEpoch' | 'purpose'
  | 'parentInputHash' | 'targetDefinitionHash' | 'targetDefinitionEncrypted' | 'generatedBy' | 'retryCount'> & { leaseToken: string }

/** Claim runnable INITIAL work in workers and a single requested row for manual processing. */
export async function claimBundleAnalyses(limit: number, id?: string): Promise<ClaimedBundleAnalysis[]> {
  const token = randomUUID()
  const leaseUntil = new Date(Date.now() + assessmentReportConfig().leaseMs)
  const scope = id === undefined
    ? Prisma.sql`purpose = 'INITIAL' AND status = 'PENDING' AND next_attempt_at <= CURRENT_TIMESTAMP`
    : Prisma.sql`id = ${id} AND status IN ('PENDING', 'FAILED')`
  return prisma.$queryRaw<ClaimedBundleAnalysis[]>`
    WITH candidate AS (
      SELECT id FROM bundle_analyses
      WHERE ${scope} AND retry_count < ${maxBundleAnalysisAttempts}
        AND (lease_until IS NULL OR lease_until <= CURRENT_TIMESTAMP)
      ORDER BY next_attempt_at, created_at, id
      LIMIT ${limit} FOR UPDATE SKIP LOCKED
    )
    UPDATE bundle_analyses AS job
    SET status = 'PENDING', retry_count = job.retry_count + 1, error_code = NULL,
        lease_token = ${token}, lease_until = ${leaseUntil}, updated_at = CURRENT_TIMESTAMP
    FROM candidate WHERE job.id = candidate.id
    RETURNING job.id, job.attempt_id AS "attemptId", job.attempt_epoch AS "attemptEpoch", job.purpose,
      job.parent_input_hash AS "parentInputHash", job.target_definition_hash AS "targetDefinitionHash",
      job.target_definition_encrypted AS "targetDefinitionEncrypted", job.generated_by AS "generatedBy",
      job.retry_count AS "retryCount", job.lease_token AS "leaseToken"
  `
}

export async function expireExhaustedBundleLeases() {
  await prisma.$executeRaw`
    WITH exhausted AS (
      SELECT id FROM bundle_analyses WHERE purpose = 'INITIAL' AND status = 'PENDING'
        AND retry_count >= ${maxBundleAnalysisAttempts} AND (lease_until IS NULL OR lease_until <= CURRENT_TIMESTAMP)
      LIMIT 25 FOR UPDATE SKIP LOCKED
    )
    UPDATE bundle_analyses AS job SET status = 'FAILED', error_code = 'BUNDLE_ANALYSIS_RETRY_EXHAUSTED',
      lease_token = NULL, lease_until = NULL, updated_at = CURRENT_TIMESTAMP
    FROM exhausted WHERE job.id = exhausted.id
  `
}
