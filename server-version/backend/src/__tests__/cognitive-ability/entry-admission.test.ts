import { generateKeyPairSync, sign } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cognitiveAbilitySchoolConsentVersion } from '../../modules/cognitive-ability/contract/school-consent'
import { cognitiveAbilityTeacherConsentVersion } from '../../modules/cognitive-ability/contract/teacher-consent'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import type { CompositePublicationPlanV1 } from '../../modules/assessment-runtime/composite-publication-plan'
import {
  cognitiveAbilityEducationReviewSigningBytes,
  isVerifiedCognitiveAbilityEducationReview,
  loadCognitiveAbilityEducationReview,
  verifyCognitiveAbilityEducationReview,
} from '../../modules/cognitive-ability/runtime/entry-admission-review'
import { readCognitiveAbilityEducationGrant } from '../../modules/cognitive-ability/runtime/entry-admission-grants'
import { readCognitiveAbilityTeacherSelfConsentVersions } from '../../modules/cognitive-ability/runtime/entry-admission-consent'
import { admitCognitiveAbilityEducationPlan } from '../../modules/cognitive-ability/runtime/entry-admission'
import { selectCognitiveAbilityBattery } from '../../modules/cognitive-ability/runtime/battery-plan'

const access = vi.hoisted(() => ({ authorizeAuthor: vi.fn(), readUse: vi.fn(), readSource: vi.fn() }))
vi.mock('../../modules/education-tools/private-tool.access', () => ({ authorizePrivateTool: access.authorizeAuthor }))
vi.mock('../../modules/education-tools/public-source.catalog', () => ({ readEducationPublicUse: access.readUse }))
vi.mock('../../modules/assessment-authorization/cognitive-profile-approved-source', () => ({ readApprovedCognitiveProfileArtifact: access.readSource }))

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const hash = (value: string) => canonicalHash(value)
const now = new Date('2026-11-30T00:00:00Z')
const scope = { entryType: 'TEACHER' as const, organizationId: id(1), recipientId: id(2),
  compositeId: id(3), assignmentId: id(4), subjectId: id(5) }
const reviewKeys = generateKeyPairSync('ed25519')
const tx = { $queryRaw: vi.fn() } as unknown as Prisma.TransactionClient

function reviewedPayload() {
  const selection = { productId: 'ENMR', variant: 'choice', ageBand: 'A5', form: 'A' } as const
  const battery = selectCognitiveAbilityBattery(selection)
  const bankVersion = { key: 'fixture-bank', version: '1.0.0', sha256: hash('bank') }
  const file = { fileId: 'fixture-private.json', sha256: hash('file') }
  const itemIds = Array.from({ length: 30 }, (_, n) => 'item-' + n)
  return {
    ...scope, schemaVersion: 1, status: 'PUBLISHED', selection, batteryVersion: battery.batteryVersion, blueprintHash: battery.blueprintHash,
    expertReviewHash: hash('expert'), reviewFrom: '2026-11-01T00:00:00Z', reviewUntil: '2026-12-01T00:00:00Z',
    purpose: 'CONTROLLED_RESEARCH', ageMonths: 240, ageVerifiedMonth: '2026-11', deviceMode: 'DESKTOP', locale: 'zh-CN',
    consent: { version: cognitiveAbilityTeacherConsentVersion, hash: hash('consent'), guardianConsentId: null, guardianHash: null },
    slots: [{
      itemId: id(6), slotKey: 'R01', profileArtifactHash: hash('profile'), bankVersion,
      formVersion: { key: 'fixture-form-a', version: '1.0.0', sha256: hash('form') }, rubricVersion: null,
      practiceItemIds: ['fixture-practice'], itemIds, permutation: itemIds.map((_, n) => n), optionsPermutation: [],
      bankFiles: [file], rightsApproval: {
        reviewKey: 'fixture-rights', reviewVersion: '1.0.0', bankVersion, uses: ['CONTROLLED_RESEARCH'], entryTypes: ['TEACHER'],
        locales: ['zh-CN'], validFrom: '2026-11-01T00:00:00Z', validUntil: '2026-12-01T00:00:00Z',
        reviewedFiles: [{ ...file, evidenceSha256: hash('rights evidence') }],
      },
    }],
  }
}

function signFixture(payload: unknown) {
  return { payload, signature: sign(null, cognitiveAbilityEducationReviewSigningBytes(payload), reviewKeys.privateKey).toString('base64url') }
}

const pointer = { bindingHash: hash('binding'), configurationHash: hash('configuration'), authorizationId: id(7), authorizationRevision: 1 }
const assignment = {
  configId: id(8), createdBy: scope.recipientId, profile: 'research', profileDefinitionVersion: null,
  resolvedConfigHash: null, resolvedConfigSnapshotEncrypted: null, resolvedReportSnapshotEncrypted: null,
  courseSnapshot: { selectedEducationCognitiveProfile: {
    schemaVersion: 1, product: 'TEACHER', organizationId: scope.organizationId, configId: id(8),
    artifactHash: hash('profile'), selectedBinding: pointer,
  } },
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => vi.unstubAllEnvs())

describe('reviewed controlled course admission', () => {
  it('accepts an exact signed private receipt and rejects tampering, expiry and a foreign organization or assignee', () => {
    const payload = reviewedPayload()
    const envelope = signFixture(payload)
    const approved = verifyCognitiveAbilityEducationReview({ envelope, scope, key: reviewKeys.publicKey, now })
    expect(approved).not.toBeNull()
    expect(isVerifiedCognitiveAbilityEducationReview(approved!)).toBe(true)
    expect(isVerifiedCognitiveAbilityEducationReview({ ...approved! })).toBe(false)
    expect(verifyCognitiveAbilityEducationReview({
      envelope: { ...envelope, payload: { ...payload, expertReviewHash: hash('changed') } }, scope, key: reviewKeys.publicKey, now,
    })).toBeNull()
    expect(verifyCognitiveAbilityEducationReview({ envelope, scope, key: reviewKeys.publicKey, now: new Date(payload.reviewUntil) })).toBeNull()
    for (const foreign of [{ ...scope, organizationId: id(91) }, { ...scope, assignmentId: id(92) }, { ...scope, subjectId: id(93) }]) {
      expect(verifyCognitiveAbilityEducationReview({ envelope, scope: foreign, key: reviewKeys.publicKey, now })).toBeNull()
    }
  })

  it('binds School opt-in to the actual examiner and separate student record', () => {
    const schoolScope = { ...scope, entryType: 'SCHOOL' as const, examinerId: id(44) }
    const original = reviewedPayload()
    const payload = { ...original, ...schoolScope, purpose: 'EDUCATIONAL_USE',
      consent: { ...original.consent, version: cognitiveAbilitySchoolConsentVersion,
        assentConsentId: id(45), observerConsentHash: hash('accepted observer'), guardianConsentId: null, guardianHash: null } }
    const check = (value: unknown, expected = schoolScope) =>
      verifyCognitiveAbilityEducationReview({ envelope: signFixture(value), scope: expected, key: reviewKeys.publicKey, now })
    expect(check(payload)).not.toBeNull()
    expect(check(payload, { ...schoolScope, examinerId: id(46) })).toBeNull()
    const { observerConsentHash: _observer, ...withoutObserver } = payload.consent
    const { assentConsentId: _assent, ...withoutAssent } = payload.consent
    expect(check({ ...payload, consent: withoutObserver })).toBeNull()
    expect(check({ ...payload, consent: withoutAssent })).toBeNull()
    expect(check({ ...payload, purpose: 'CONTROLLED_RESEARCH' })).toBeNull()
    expect(check({ ...payload, slots: payload.slots.map(slot => ({ ...slot, letterLiteracyEvidenceSha256: hash('unrelated') })) })).toBeNull()
  })

  it('requires a configured reviewer and derives the current age from the verified month', async () => {
    vi.stubEnv('COGNITIVE_ABILITY_PRIVATE_REVIEW_DIR', '')
    vi.stubEnv('COGNITIVE_ABILITY_REVIEW_PUBLIC_KEY', '')
    await expect(loadCognitiveAbilityEducationReview(scope, now)).resolves.toBeNull()
    const olderFacts = signFixture({ ...reviewedPayload(), ageVerifiedMonth: '2026-10' })
    expect(verifyCognitiveAbilityEducationReview({ envelope: olderFacts, scope, key: reviewKeys.publicKey, now }))
      .toMatchObject({ ageMonthsAtStart: 241 })
    const futureFacts = signFixture({ ...reviewedPayload(), ageVerifiedMonth: '2026-12' })
    expect(verifyCognitiveAbilityEducationReview({ envelope: futureFacts, scope, key: reviewKeys.publicKey, now })).toBeNull()
  })

  it('blocks an absent original pin and a foreign tenant before loading any grant or artifact', async () => {
    for (const value of [
      { organizationId: scope.organizationId, assignment: { ...assignment, courseSnapshot: null } },
      { organizationId: id(41), assignment },
    ]) {
      await expect(readCognitiveAbilityEducationGrant(tx, { ...value, entry: 'TEACHER' })).rejects.toMatchObject({ code: 'ENTRY_UNAVAILABLE' })
    }
    expect(access.authorizeAuthor).not.toHaveBeenCalled()
    expect(access.readUse).not.toHaveBeenCalled()
    expect(access.readSource).not.toHaveBeenCalled()
  })

  it('blocks a revoked exact source-use grant before loading the profile artifact', async () => {
    access.authorizeAuthor.mockResolvedValue(undefined)
    access.readUse.mockResolvedValue(new Map())
    await expect(readCognitiveAbilityEducationGrant(tx, {
      assignment, organizationId: scope.organizationId, entry: 'TEACHER',
    })).rejects.toMatchObject({ code: 'ENTRY_UNAVAILABLE' })
    expect(access.readUse).toHaveBeenCalledWith(tx,
      { entry: 'TEACHER', organizationId: scope.organizationId, principal: { userId: scope.recipientId, accountDomain: 'SCHOOL' } },
      [`education-source:COGNITIVE_PROFILE:${id(8)}:${hash('profile')}`], true,
      new Map([[`education-source:COGNITIVE_PROFILE:${id(8)}:${hash('profile')}`, [pointer]]]), true)
    expect(access.readSource).not.toHaveBeenCalled()
  })

  it('recognizes consent only for exact, pinned and fully controlled standalone compositions', async () => {
    const db = { $queryRaw: vi.fn().mockResolvedValue([
      { versionId: id(31), provider: 'COGNITIVE_CONFIG', profilePin: true, testType: 'enmr_choice', engineVersion: '1.0.0', scoringVersion: '1.0.0' },
      { versionId: id(32), provider: 'COGNITIVE_CONFIG', profilePin: true, testType: 'enmr_choice', engineVersion: '1.0.0', scoringVersion: '1.0.0' },
      { versionId: id(32), provider: 'PUBLIC_FORM', profilePin: false, testType: null, engineVersion: null, scoringVersion: null },
      { versionId: id(33), provider: 'COGNITIVE_CONFIG', profilePin: false, testType: 'enmr_choice', engineVersion: '1.0.0', scoringVersion: '1.0.0' },
      { versionId: id(34), provider: 'COGNITIVE_CONFIG', profilePin: true, testType: 'enmr_choice', engineVersion: '9.0.0', scoringVersion: '1.0.0' },
    ]) } as unknown as Prisma.TransactionClient
    await expect(readCognitiveAbilityTeacherSelfConsentVersions(db, [id(31), id(32), id(33), id(34)])).resolves.toEqual(new Set([id(31)]))
  })

  it('passes through a non-controlled plan and denies a controlled plan without the original education START proof', async () => {
    const nonControlled = { compositeId: scope.compositeId, slots: [] } as unknown as CompositePublicationPlanV1
    const controlled = { ...nonControlled, slots: [{ unitType: 'COGNITIVE', testType: 'enmr_choice',
      sessionSnapshot: { engineVersion: '1.0.0', scoringVersion: '1.0.0' },
    }] } as unknown as CompositePublicationPlanV1
    const input = { identity: undefined, educationStart: undefined, assignments: new Map(), recipientId: scope.recipientId, now }
    await expect(admitCognitiveAbilityEducationPlan(tx, { ...input, plan: nonControlled })).resolves.toBe(nonControlled)
    await expect(admitCognitiveAbilityEducationPlan(tx, { ...input, plan: controlled })).rejects.toMatchObject({ code: 'ENTRY_UNAVAILABLE' })
    const unsupported = { ...controlled, slots: [{ unitType: 'COGNITIVE', testType: 'enmr_choice',
      sessionSnapshot: { engineVersion: '2.0.0', scoringVersion: '1.0.0' },
    }] } as unknown as CompositePublicationPlanV1
    await expect(admitCognitiveAbilityEducationPlan(tx, { ...input, plan: unsupported })).rejects.toMatchObject({ code: 'ENTRY_UNAVAILABLE' })
    expect(tx.$queryRaw).not.toHaveBeenCalled()
  })
})
