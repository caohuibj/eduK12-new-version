import type { Prisma } from '@prisma/client'
import { generateCompositeUnitSeeds, type CompositePublicationPlanV1 } from '../../../modules/assessment-runtime/composite-publication-plan'

/** Isolated runner/FINAL fixture: a single task is not an assignable project publication. */
export async function seedStandaloneTaskAttempt(tx: Prisma.TransactionClient, input: {
  id: string; compositeAssessmentId: string; plan: CompositePublicationPlanV1; userId: string; participantKey: string
  attemptNo: number; subjectUserId: string; respondentUserId: string; episodeId: string; assignmentRef: string
  consentId?: string; receiptOnly: false
}) {
  const { plan, ...attempt } = input
  const seeds = generateCompositeUnitSeeds(plan, attempt.id, 1)
  await tx.compositeAssessmentAttempt.create({ data: {
    ...attempt, status: 'IN_PROGRESS', deliveryMode: 'FINAL_ONLY', runtimeGeneration: 'UNIFIED_V1', attemptEpoch: 1,
    publicationHash: plan.publicationHash, frozenActiveSlotSetHash: plan.slotSetHash, unitSeedsEncrypted: seeds?.encrypted,
  } })
}
