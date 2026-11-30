import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '../../config/database'
import { loadCompositePublicationPlan } from '../../modules/assessment-runtime/composite-publication-plan'
import { allocateCampusActivityParticipants } from '../../modules/campus/activity.allocation'
import { createCampusActivity } from '../../modules/campus/activity.service'
import { createCampusActivityRunDraft } from '../../modules/campus/activity.runs'
import { seedStudentDevelopmentForm } from '../../modules/student-development/compile'
import { prepareRehearsalTrack } from '../../modules/student-development/rehearsal-prepare'
import { setupEducationRuntimeActors } from '../integration/educationLibraryRuntimeFixture'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip
const version = '1.0.0'

function requestForForm(planKey: string, form: 'A' | 'B', organizationId: string) {
  for (let n = 0; n < 256; n++) {
    const requestId = randomUUID()
    if (seedStudentDevelopmentForm({ assignmentOpaqueId: requestId, planKey, version, counterbalanceSalt: organizationId }).form === form)
      return requestId
  }
  throw new Error('No fixture request for the intended counterbalance bucket')
}

suite('School draft linked-visit form selection', () => {
  let seed: Awaited<ReturnType<typeof setupEducationRuntimeActors>>
  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    vi.stubEnv('STUDENT_DEVELOPMENT_SUPPORT_REHEARSAL', 'true')
    seed = await setupEducationRuntimeActors(prisma, 'SCHOOL')
  })
  afterAll(() => vi.unstubAllEnvs())

  it.each([
    ['G_A', 'G_B', 'A'], ['G_C_S_1', 'G_C_S_2', 'B'], ['G_C_N_1', 'G_C_N_2', 'A'],
  ] as const)('%s → %s inherits the exact initial form, even when the second request would draw the other form', async (initial, followUp, expectedForm) => {
    const { organizationId } = seed
    const actor = seed.manager
    const activity = await createCampusActivity({ actor, organizationId, title: 'Synthetic linked visits', purpose: 'STUDENT_WELLBEING' })
    const scope = { actor, organizationId, courseId: activity.id }
    const run = await createCampusActivityRunDraft({ ...scope, name: 'Synthetic draft' })
    const workflow = { ...scope, runId: run.id }
    const prepare = (planKey: string, requestId: string, expectedVersion: number, band: 'G79' | 'G46' = 'G79') =>
      prisma.$transaction(tx => prepareRehearsalTrack(tx, workflow, { requestId, expectedVersion,
        subjectMembershipId: seed.participantMembershipId!,
        selection: { planKey, version, band, role: 'student', subject: 'general' } }))
    const originalId = requestForForm(initial, expectedForm, organizationId)
    const followUpId = requestForForm(followUp, expectedForm === 'A' ? 'B' : 'A', organizationId)

    await expect(prepare(initial, originalId, run.version)).rejects.toThrow('REPORT_RESTRICTED')
    await allocateCampusActivityParticipants({ ...scope, classUnitIds: [seed.classUnitId!],
      requestKey: randomUUID(), expectedVersion: activity.version })
    await expect(prepare(followUp, followUpId, run.version)).rejects.toThrow('REFERENCE_MISMATCH')
    const prior = await prepare(initial, originalId, run.version)
    await expect(prepare(followUp, followUpId, run.version + 1, 'G46')).rejects.toThrow('REFERENCE_MISMATCH')
    const next = await prepare(followUp, followUpId, run.version + 1)
    expect(await prepare(followUp, followUpId, run.version + 1)).toEqual(next)
    for (const prepared of [prior, next]) {
      const publication = await loadCompositePublicationPlan(prepared.publicationHash)
      const tasks = publication.slots.filter(slot => slot.unitType === 'COGNITIVE')
      expect(tasks).toHaveLength(initial === 'G_A' ? 3 : 1)
      for (const task of tasks) expect(task.sessionSnapshot.config).toMatchObject({ form: expectedForm, band: 'G79' })
    }

    // Two independently prepared first visits for the same case cannot identify which one a new follow-up refers to.
    await prepare(initial, randomUUID(), run.version + 2)
    await expect(prepare(followUp, randomUUID(), run.version + 3)).rejects.toThrow('REFERENCE_MISMATCH')
  }, 15_000)
})
