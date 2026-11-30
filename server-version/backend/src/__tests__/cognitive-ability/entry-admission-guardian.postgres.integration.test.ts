import { PrismaClient, type Prisma } from '@prisma/client'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createAttemptConsent } from '../../modules/assessment-identity/identity'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import type { CompositePublicationPlanV1 } from '../../modules/assessment-runtime/composite-publication-plan'
import {
  cognitiveAbilityFormDigest,
  freezeCognitiveAbilityBinding,
  projectCognitiveAbilityBindingMetadata,
  type CognitiveAbilityBinding,
} from '../../modules/cognitive-ability/contract/freeze'
import { assertCognitiveAbilityEducationGuardianCurrent } from '../../modules/cognitive-ability/runtime/entry-admission-guardian'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip
const ref = (key: string) => ({ key, version: '1.0.0', sha256: canonicalHash(key) })

function fixtureBinding(guardianConsent?: CognitiveAbilityBinding['guardianConsent']) {
  const form = {
    bankVersion: ref('guardian-fixture'), practiceItemIds: ['warmup'], itemIds: ['fixture-item'],
    permutation: [0], optionsPermutation: [],
  }
  return freezeCognitiveAbilityBinding({
    ...form, productId: 'ENMR', batteryVersion: '1.0.0', taskId: 'R01', ageBand: 'A1', ageMonths: 91, entryType: 'SCHOOL',
    assignedConfigIdentity: { configId: randomUUID(), testType: 'enmr_choice', configVersion: '1.0.0',
      engineVersion: '1.0.0', scoringVersion: '1.0.0', reportVersion: '1.0.0', profile: 'research' },
    formVersion: { ...ref('guardian-form'), sha256: cognitiveAbilityFormDigest(form) },
    protocolVersion: ref('enmr_choice/1.0.0/1.0.0'), rightsVersion: ref('rights'), rubricVersion: null,
    calibrationVersion: null, normVersion: null, compositeVersion: null, reportVersion: ref('report'),
    deviceMode: 'DESKTOP', assessorMode: 'SELF', locale: 'zh-CN', consentVersion: 'school-controlled-fixture-v1',
    permissionHash: canonicalHash('local fixture'), ...(guardianConsent ? { guardianConsent } : {}),
  })
}

async function addConsent(tx: Prisma.TransactionClient, input: Parameters<typeof createAttemptConsent>[0]) {
  const record = createAttemptConsent(input)
  return tx.assessmentAttemptConsent.create({ data: {
    id: record.consentId, subjectUserId: record.subjectUserId, respondentUserId: record.respondentUserId,
    respondentType: record.respondentType, consentVersion: record.consentVersion, consentHash: record.consentHash,
    purpose: record.purpose, visibilityScope: record.visibilityScope, shareTargetsJson: record.shareTargets,
    acceptedAt: record.acceptedAt ? new Date(record.acceptedAt) : null,
  } })
}

suite('private guardian continuation evidence in PostgreSQL', () => {
  let db: PrismaClient | undefined
  beforeAll(() => {
    requireIsolatedReleaseDatabase(url!)
    db = new PrismaClient({ datasources: { db: { url } } })
  })
  afterAll(async () => db?.$disconnect())

  it('checks original guardian, relationship and accepted consent before each protected write', async () => {
    const now = new Date()
    const student = randomUUID()
    const parent = randomUUID()
    const testRollback = new Error('Roll back guardian integration fixture')
    await expect(db!.$transaction(async tx => {
      await tx.user.createMany({ data: [
        { id: student, username: 'guardian-fixture-' + student, passwordHash: 'synthetic', role: 'STUDENT', accountDomain: 'SCHOOL' },
        { id: parent, username: 'guardian-fixture-' + parent, passwordHash: 'synthetic', role: 'PARENT', accountDomain: 'SCHOOL' },
      ] })
      const relation = await tx.parentStudentRelationship.create({ data: {
        parentUserId: parent, studentUserId: student, status: 'ACTIVE', approvedByUserId: student, approvedAt: now,
      } })
      const consentScope = { subjectUserId: student, purpose: 'school-controlled-fixture', consentVersion: 'school-controlled-fixture-v1',
        visibilityScope: 'PRIVATE_RESPONDENT', acceptedAt: now.toISOString() }
      const self = await addConsent(tx, { ...consentScope, respondentType: 'SELF', respondentUserId: student })
      const guardian = await addConsent(tx, { ...consentScope, respondentType: 'PARENT', respondentUserId: parent })
      const proof = { consentId: guardian.id, consentHash: guardian.consentHash, relationshipId: relation.id }
      const binding = fixtureBinding(proof)
      expect(projectCognitiveAbilityBindingMetadata(binding)).not.toHaveProperty('guardianConsent')
      const planFor = (...bindings: typeof binding[]) => ({ slots: bindings.map(cognitiveAbilityBinding =>
        ({ unitType: 'COGNITIVE', sessionSnapshot: { cognitiveAbilityBinding } })) }) as unknown as CompositePublicationPlanV1
      const input = { plan: planFor(binding, binding), subjectId: student, consentId: self.id, now }
      await expect(assertCognitiveAbilityEducationGuardianCurrent(tx, input)).resolves.toBeUndefined()
      await expect(assertCognitiveAbilityEducationGuardianCurrent(tx, { ...input, plan: planFor(fixtureBinding()) }))
        .rejects.toMatchObject({ code: 'CONSENT_REQUIRED' })
      await expect(assertCognitiveAbilityEducationGuardianCurrent(tx, { ...input, subjectId: randomUUID() }))
        .rejects.toMatchObject({ code: 'CONSENT_REQUIRED' })
      await expect(assertCognitiveAbilityEducationGuardianCurrent(tx, { ...input, plan: planFor(binding,
        fixtureBinding({ ...proof, consentHash: canonicalHash('unrelated consent') })) })).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' })

      await tx.parentStudentRelationship.update({ where: { id: relation.id }, data: {
        status: 'REVOKED', revokedAt: now, revokedByUserId: parent,
      } })
      const replacement = await tx.parentStudentRelationship.create({ data: {
        parentUserId: parent, studentUserId: student, status: 'ACTIVE', approvedByUserId: student, approvedAt: now,
      } })
      await expect(assertCognitiveAbilityEducationGuardianCurrent(tx, input)).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' })
      const rebound = { ...input, plan: planFor(fixtureBinding({ ...proof, relationshipId: replacement.id })) }
      await expect(assertCognitiveAbilityEducationGuardianCurrent(tx, rebound)).resolves.toBeUndefined()
      await tx.assessmentAttemptConsent.update({ where: { id: guardian.id }, data: { revokedAt: now } })
      await expect(assertCognitiveAbilityEducationGuardianCurrent(tx, rebound)).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' })
      throw testRollback
    })).rejects.toBe(testRollback)
  }, 30_000)
})
