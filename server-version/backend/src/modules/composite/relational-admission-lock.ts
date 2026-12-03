import type { Prisma } from '@prisma/client'

export type RelationalPublicationHeader = {
  status: string
  trainingContentSnapshotHash: string | null
  updatedAt: Date
}

/** Relational admissions (Run executions, relational products, bundle children)
 * may admit different participants of the same Composite concurrently: the
 * published row is taken FOR SHARE so publication and content mutations (which
 * hold FOR UPDATE) still order after in-flight admissions, while participants
 * no longer serialize behind each other. One participant's replay check and
 * attemptNo allocation stay serialized by a participant-scoped advisory lock;
 * the (compositeAssessmentId, participantKey, attemptNo) unique constraint
 * remains the final backstop. */
export async function lockRelationalAdmission(
  tx: Pick<Prisma.TransactionClient, '$queryRaw'>,
  compositeId: string,
  participantKey: string,
): Promise<RelationalPublicationHeader | undefined> {
  // Coalesce the composite FOR SHARE row lock and participant-scoped advisory
  // lock into one lock-ordered roundtrip: locked_publication materializes and
  // holds FOR SHARE on composite_assessments before CROSS JOIN LATERAL acquires
  // pg_advisory_xact_lock. A hash collision only causes conservative extra
  // serialization; prefix and tuple encoding keep this namespace separate.
  const identity = JSON.stringify(['relational-admission-v1', compositeId, participantKey])
  const [publication] = await tx.$queryRaw<RelationalPublicationHeader[]>`
    WITH locked_publication AS MATERIALIZED (
      SELECT status, training_content_snapshot_hash AS "trainingContentSnapshotHash", updated_at AS "updatedAt"
      FROM composite_assessments WHERE id=${compositeId} FOR SHARE
    )
    SELECT p.*
    FROM locked_publication p
    CROSS JOIN LATERAL (
      SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${identity}, 0))
    ) advisory_lock
  `
  return publication
}
