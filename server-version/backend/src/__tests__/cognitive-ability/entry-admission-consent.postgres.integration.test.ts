import { PrismaClient } from '@prisma/client'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { acceptPendingAttemptConsent } from '../../modules/assessment-identity/identity'
import { createSqlRelationalAssignmentRepository } from '../../modules/assessment-relational/repository'
import { createRunPendingConsent } from '../../modules/assessment-run/consent'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { cognitiveAbilityTeacherConsentPolicy, cognitiveAbilityTeacherConsentVersion } from '../../modules/cognitive-ability/contract/teacher-consent'
import { selectCognitiveAbilityBattery } from '../../modules/cognitive-ability/runtime/battery-plan'
import { readCognitiveAbilityEducationConsent } from '../../modules/cognitive-ability/runtime/entry-admission'
import { cognitiveAbilityEducationReviewSigningBytes, verifyCognitiveAbilityEducationReview } from '../../modules/cognitive-ability/runtime/entry-admission-review'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip
const hash = (value: string) => canonicalHash(value)

suite('Teacher controlled cognitive ability consent in migrated PostgreSQL', () => {
  let db: PrismaClient | undefined
  beforeAll(() => {
    requireIsolatedReleaseDatabase(url!)
    db = new PrismaClient({ datasources: { db: { url } } })
  })
  afterAll(async () => db?.$disconnect())

  it('issues the exact opt-in and requires the current accepted lineage before START', async () => {
    const now = new Date()
    const expires = new Date(now.getTime() + 3_600_000).toISOString()
    const reviewer = generateKeyPairSync('ed25519')
    const actor = randomUUID()
    const assignmentId = randomUUID()
    const resource = { resourceKind: 'BUNDLE', resourceKey: `education-composition:TEACHER:${randomUUID()}:TEACHER:SELF:1.0.0`, resourceVersion: '1.0.0' } as const
    const request = { ...resource, subjectUserId: actor, respondentUserId: actor, respondentRole: 'TEACHER',
      createdByUserId: actor, perspective: 'SELF_REPORT', visibilityPolicyKey: cognitiveAbilityTeacherConsentPolicy }
    const scope = { entryType: 'TEACHER' as const, organizationId: randomUUID(), recipientId: actor, compositeId: randomUUID(), assignmentId, subjectId: actor }
    const selection = { productId: 'ENMR', variant: 'choice', ageBand: 'A5', form: 'A' } as const
    const battery = selectCognitiveAbilityBattery(selection)
    const bankVersion = { key: 'teacher-fixture-bank', version: '1.0.0', sha256: hash('teacher-fixture-bank') }
    const itemIds = Array.from({ length: 30 }, (_, n) => 'test-' + n)
    const archive = { fileId: 'teacher-fixture.json', sha256: hash('teacher-fixture-file') }
    const testRollback = new Error('Roll back exact isolated consent fixture')

    const signedReview = (consentHash: string) => {
      const payload = {
        ...scope, schemaVersion: 1, status: 'PUBLISHED', selection, batteryVersion: battery.batteryVersion, blueprintHash: battery.blueprintHash,
        expertReviewHash: hash('expert'), reviewFrom: now.toISOString(), reviewUntil: expires,
        purpose: 'CONTROLLED_RESEARCH', ageMonths: 245, ageVerifiedMonth: now.toISOString().slice(0, 7), deviceMode: 'DESKTOP', locale: 'zh-CN',
        consent: { version: cognitiveAbilityTeacherConsentVersion, hash: consentHash, guardianConsentId: null, guardianHash: null },
        slots: [{
          itemId: randomUUID(), slotKey: 'R01', profileArtifactHash: hash('profile'), bankVersion, rubricVersion: null,
          formVersion: { key: 'teacher-fixture-A', version: '1.0.0', sha256: hash('form') },
          practiceItemIds: ['warmup'], itemIds, permutation: itemIds.map((_, index) => index), optionsPermutation: [],
          bankFiles: [archive], rightsApproval: {
            reviewKey: 'fixture-rights', reviewVersion: '1.0.0', bankVersion,
            uses: ['CONTROLLED_RESEARCH'], entryTypes: ['TEACHER'], locales: ['zh-CN'],
            validFrom: now.toISOString(), validUntil: expires, reviewedFiles: [{ ...archive, evidenceSha256: hash('rights') }],
          },
        }],
      }
      const signature = sign(null, cognitiveAbilityEducationReviewSigningBytes(payload), reviewer.privateKey).toString('base64url')
      const receipt = verifyCognitiveAbilityEducationReview({ envelope: { payload, signature }, scope, key: reviewer.publicKey, now })
      if (!receipt) throw new Error('Synthetic test review did not seal')
      return receipt
    }

    await expect(db!.$transaction(async tx => {
      await tx.user.create({ data: { id: actor, username: 'ability-teacher-' + actor, role: 'TEACHER', accountDomain: 'SCHOOL', passwordHash: 'test' } })
      const episode = await tx.assessmentEpisode.create({ data: { subjectUserId: actor, initiatedByUserId: actor, initiationMode: 'TEACHER_CAMPAIGN' } })
      await expect(createRunPendingConsent(tx, { ...request, visibilityPolicyKey: 'EDUCATION_PRIVATE_COMPOSITION_V1' })).resolves.toBeNull()
      await expect(createRunPendingConsent(tx, { ...request, resourceKey: request.resourceKey.replace('TEACHER:SELF', 'TEACHER:STUDENT_REPORT') }))
        .rejects.toMatchObject({ code: 'RUN_CONSENT_POLICY_UNSUPPORTED' })
      const consentId = await createRunPendingConsent(tx, request)
      if (!consentId) throw new Error('Expected explicit consent')
      const root = await tx.assessmentAttemptConsent.findUniqueOrThrow({ where: { id: consentId } })
      expect(root).toMatchObject({ consentVersion: cognitiveAbilityTeacherConsentVersion,
        respondentType: 'SELF', acceptedAt: null, visibilityScope: 'PRIVATE_RESPONDENT', shareTargetsJson: [] })
      const repository = createSqlRelationalAssignmentRepository(tx)
      const relationshipSnapshot = {
        schemaVersion: 1, relationshipKind: 'SELF', relationshipRef: null, subjectUserId: actor, subjectRole: 'TEACHER',
        respondentUserId: actor, respondentRole: 'TEACHER', courseId: null, verifiedAt: now.toISOString(), facts: {},
      } as const
      await repository.create({
        ...resource, assignmentId, episodeId: episode.id, subjectUserId: actor, subjectRole: 'TEACHER',
        respondentUserId: actor, respondentRole: 'TEACHER', createdByUserId: actor,
        relationshipKind: 'SELF', relationshipRef: null, relationshipSnapshot, relationshipSnapshotHash: canonicalHash(relationshipSnapshot),
        perspective: 'SELF_REPORT', consentId, visibilityPolicyKey: cognitiveAbilityTeacherConsentPolicy,
        policyDomain: 'ORGANIZATION_RUN', status: 'OPEN', analysisMode: 'INDIVIDUAL_ONLY', applicabilityHash: hash('scope'),
        minimumRespondents: null, createdAt: now.toISOString(), startedAt: null, completedAt: null, revokedAt: null,
      })
      const assignment = await repository.findById(assignmentId)
      await expect(repository.resolveAcceptedConsent(assignment!)).resolves.toBeNull()
      const identity = { assignmentRef: assignmentId, subjectUserId: actor, respondentUserId: actor, consentId: null }
      await expect(readCognitiveAbilityEducationConsent(tx, signedReview(root.consentHash), identity, now))
        .rejects.toMatchObject({ code: 'CONSENT_REQUIRED' })

      const accepted = acceptPendingAttemptConsent({ pending: {
        consentId, priorConsentId: null, subjectUserId: actor, respondentUserId: actor, respondentType: 'SELF',
        consentVersion: root.consentVersion, consentHash: root.consentHash, purpose: root.purpose,
        visibilityScope: root.visibilityScope, shareTargets: [], acceptedAt: null, revokedAt: null,
      }, acceptedAt: now.toISOString() })
      await tx.assessmentAttemptConsent.create({ data: {
        id: accepted.consentId, priorConsentId: consentId, subjectUserId: actor, respondentUserId: actor, respondentType: 'SELF',
        consentVersion: accepted.consentVersion, consentHash: accepted.consentHash, purpose: accepted.purpose,
        visibilityScope: accepted.visibilityScope, shareTargetsJson: [], acceptedAt: now,
      } })
      const reviewed = signedReview(accepted.consentHash)
      const exact = { ...identity, consentId: accepted.consentId }
      await expect(readCognitiveAbilityEducationConsent(tx, reviewed, exact, now)).resolves.toEqual({
        version: cognitiveAbilityTeacherConsentVersion, hash: accepted.consentHash, guardianHash: null,
      })
      await expect(readCognitiveAbilityEducationConsent(tx, signedReview(root.consentHash), exact, now))
        .rejects.toMatchObject({ code: 'CONSENT_REQUIRED' })
      await tx.assessmentAttemptConsent.update({ where: { id: consentId }, data: { revokedAt: now } })
      await expect(readCognitiveAbilityEducationConsent(tx, reviewed, exact, now)).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' })
      throw testRollback
    })).rejects.toBe(testRollback)
  }, 30_000)
})
