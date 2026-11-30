import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma as db } from '../../config/database'
import { csrfProtection } from '../../middleware/csrf'
import { generateToken } from '../../utils/jwt'
import { CSRF_HEADER_NAME, SCHOOL_AUTH_COOKIE_NAME, SCHOOL_CSRF_COOKIE_NAME } from '../../utils/authCookies'
import { changeEntryGrant } from '../../modules/admin-permissions/service'
import { approveCognitiveProfile, previewCognitiveProfileApproval } from '../../modules/assessment-authorization/cognitive-profile-approval'
import { grantEducationCognitiveProfileUse } from '../../modules/assessment-authorization/education-cognitive-profile-use'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { loadCompositePublicationPlan } from '../../modules/assessment-runtime/composite-publication-plan'
import { issueAdminContentRoot } from '../../modules/measurement-content/admin-authority.service'
import { createPrivateTool, freezePrivateTool, updatePrivateTool } from '../../modules/education-tools/private-tool.service'
import { addPrivateCompositionRunTrack } from '../../modules/education-tools/private-tool.run-adapter'
import { listEducationPublicSources } from '../../modules/education-tools/public-source.catalog'
import activityRouter from '../../modules/campus/activity.run.routes'
import compositeRouter from '../../modules/campus/composite.routes'
import { cognitiveAbilityFormDigest } from '../../modules/cognitive-ability/contract/freeze'
import { cognitiveAbilitySchoolConsentPurpose, cognitiveAbilitySchoolConsentVersion } from '../../modules/cognitive-ability/contract/school-consent'
import { compileMatrixFixedForms } from '../../modules/cognitive-ability/matrix/forms'
import { generateMatrixCandidateBanks } from '../../modules/cognitive-ability/matrix/generator'
import { selectCognitiveAbilityBattery } from '../../modules/cognitive-ability/runtime/battery-plan'
import { cognitiveAbilityEducationReviewSigningBytes } from '../../modules/cognitive-ability/runtime/entry-admission-review'
import { publishCognitiveConfig, retireCognitiveConfig } from '../../modules/cognitive/release.service'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'
import { setupEducationLibraryRuntimeFixture } from '../integration/educationLibraryRuntimeFixture'

vi.hoisted(() => {
  process.env.COGNITIVE_MODULE_ENABLED = 'true'
  process.env.COMPOSITE_WHOLE_V2_ENABLED = 'true'
})
const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip
const identity = (key: string) => ({ key, version: '1.0.0', sha256: canonicalHash(key) })
const proof = () => ({ tokenVersion: 0, adminVerifiedAt: Math.floor(Date.now() / 1000), adminSessionId: 'school-cognitive-test' })

suite('School controlled examiner and independent participant choices through HTTP and PostgreSQL', () => {
  let server: Server, base: string, directory: string
  const keys = generateKeyPairSync('ed25519')
  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    const env = new URL(process.env.DATABASE_URL!)
    expect(env.pathname).toBe(new URL(url!).pathname)
    directory = await mkdtemp(join(tmpdir(), 'eduk12-school-ability-test-'))
    vi.stubEnv('COGNITIVE_ABILITY_PRIVATE_MATRIX_DIR', directory)
    vi.stubEnv('COGNITIVE_ABILITY_PRIVATE_REVIEW_DIR', directory)
    vi.stubEnv('COGNITIVE_ABILITY_REVIEW_PUBLIC_KEY', keys.publicKey.export({ format: 'pem', type: 'spki' }).toString())
    process.env.DATA_ENCRYPTION_KEY ||= '55'.repeat(32)
    process.env.DATA_PSEUDONYM_KEY ||= '56'.repeat(32)
    process.env.CAMPUS_ELIGIBILITY_HMAC_KEY ||= '57'.repeat(32)
    const app = express()
    app.use(express.json())
    app.use('/api', csrfProtection)
    app.use('/api/campus', activityRouter, compositeRouter)
    app.use((error: { statusCode?: number; code?: string; message: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) =>
      res.status(error.statusCode ?? 500).json({ code: error.code, message: error.message }))
    server = app.listen(0, '127.0.0.1')
    await new Promise<void>(resolve => { server.once('listening', resolve) })
    base = 'http://127.0.0.1:' + (server.address() as { port: number }).port + '/api/campus'
  }, 30_000)
  afterAll(async () => {
    if (server) {
      server.closeAllConnections()
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
    if (directory) await rm(directory, { force: true, recursive: true })
    vi.unstubAllEnvs()
    await db.$disconnect()
  })
  async function request(userId: string, path: string, body?: unknown) {
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } })
    const csrf = 'school-controlled-cognitive-test'
    const token = generateToken({ userId, username: user.username, role: user.role, tokenVersion: user.tokenVersion,
      accountDomain: 'SCHOOL', mfaVerifiedAt: Math.floor(Date.now() / 1000) })
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: {
      'content-type': 'application/json', cookie: SCHOOL_AUTH_COOKIE_NAME + '=' + token + '; ' + SCHOOL_CSRF_COOKIE_NAME + '=' + csrf,
      [CSRF_HEADER_NAME]: csrf,
    }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    const value = await response.json() as { data?: any; message?: string }
    return { status: response.status, ...value }
  }

  it('binds the assigned examiner after student and guardian opt in themselves and stops the live attempt on assent withdrawal', async () => {
    const f = await setupEducationLibraryRuntimeFixture({ db, product: 'SCHOOL', responseMode: 'TEACHER_REPORT', publisher: 'PSYCHOLOGY', trackCount: 0, publish: false })
    const studentId = f.subjectUserId, examinerId = f.participantUserId, organizationId = f.organizationId
    const addUser = (role: 'PARENT' | 'TEACHER', accountDomain: 'SCHOOL' | 'TRAINING') =>
      db.user.create({ data: { username: 'school-cognitive-' + randomUUID(), passwordHash: 'synthetic-only', role, accountDomain } })
    const parent = await addUser('PARENT', 'SCHOOL'), stranger = await addUser('PARENT', 'SCHOOL')
    const decliningGuardian = await addUser('PARENT', 'SCHOOL')
    await db.parentStudentRelationship.createMany({ data: [parent.id, decliningGuardian.id].map(parentUserId => ({
      parentUserId, studentUserId: studentId, status: 'ACTIVE', approvedAt: new Date(), approvedByUserId: f.managerUserId,
    })) })
    await db.organizationPersonaGrant.create({ data: { id: randomUUID(), organizationId, membershipId: f.participantMembershipId!,
      persona: 'COUNSELOR', grantedByUserId: f.managerUserId } })
    await db.organizationCapabilityGrant.create({ data: { id: randomUUID(), organizationId, membershipId: f.participantMembershipId!,
      capability: 'PSYCHOLOGY_STAFF', grantedByUserId: f.managerUserId } })

    const bank = generateMatrixCandidateBanks('eduK12-enmr-v1.0.0').choice
    const items = bank.items.map(item => ({ ...item, reviewStatus: 'APPROVED', rightsStatus: 'ALLOWED' } as const))
    const [form] = compileMatrixFixedForms({ bankVersion: bank.bankVersion, items, protocol: { kind: 'ENMR_FIXED', band: 'A1' },
      use: 'REVIEWED_PILOT', generatedAt: new Date().toISOString(), seed: 'school-consent-fixture' })
    const bankVersion = { ...identity(bank.bankVersion), sha256: bank.bankHash }
    const used = new Set([...form.practiceItemIds, ...form.orderedItemIds])
    const archive = JSON.stringify({ schemaVersion: 1, bankVersion, form, items: items.filter(item => used.has(item.itemId)) })
    const materialSha256 = createHash('sha256').update(archive).digest('hex')
    await writeFile(join(directory, materialSha256 + '.json'), archive)
    const config = await db.cognitiveTestConfig.create({ data: { testType: 'enmr_choice', configVersion: 'school-fixture-' + randomUUID(),
      name: 'Synthetic controlled ENMR', engineVersion: '1.0.0', scoringVersion: '1.0.0',
      config: { materialSha256, originalFormHash: form.formHash, plannedCount: form.orderedItemIds.length,
        report: { reportVersion: '1.0.0', referenceMode: 'none' } },
    } })
    const systemId = f.libraryAdminUserId
    await publishCognitiveConfig(config.id, systemId)
    const preview = await previewCognitiveProfileApproval(systemId, config.id, 'standard')
    await approveCognitiveProfile(systemId, config.id, 'standard', { requestId: randomUUID(),
      expectedArtifactHash: preview.artifactHash, allowedProducts: ['SCHOOL'], reason: 'Test fixture only' }, proof())
    const platformManager = await addUser('TEACHER', 'TRAINING')
    await changeEntryGrant({ actorUserId: systemId, targetUserId: platformManager.id, entry: 'HUISCHOOL',
      active: true, expectedVersion: 0, reason: 'Test fixture only', actorSession: proof() })
    const starts = new Date(Date.now() - 60_000).toISOString(), ends = new Date(Date.now() + 3_600_000).toISOString()
    const root = await issueAdminContentRoot(systemId, proof(), { requestId: randomUUID(), expectedVersion: 0, reason: 'Test fixture only',
      grant: { subjectId: platformManager.id, scope: { product: 'SCHOOL', scopeKind: 'ORGANIZATION', scopeId: organizationId,
        resourceKind: 'material', resourceKeys: [preview.configuration.measurement.releaseId] },
        capabilities: ['material.distribute'], delegableCapabilities: [], remainingDelegationDepth: 0, validFrom: starts, expiresAt: ends },
    })
    await grantEducationCognitiveProfileUse(platformManager.id, { organizationId, product: 'SCHOOL' }, config.id, 'standard', {
      requestId: randomUUID(), userId: f.managerUserId, artifactHash: preview.artifactHash,
      authorityGrantId: root.grantId, expectedAuthorityVersion: 1, validFrom: starts, expiresAt: ends, configurationName: 'Synthetic examiner configuration',
    })
    const context = { organizationId, entry: 'SCHOOL' as const, principal: { userId: f.managerUserId, accountDomain: 'SCHOOL' as const } }
    const catalog = await listEducationPublicSources(context, { kind: 'COGNITIVE' })
    const source = catalog.list.find(entry => entry.sourceId === config.id && entry.artifactHash === preview.artifactHash)!
    expect(source.selectedBinding).toBeDefined()
    const draft = await createPrivateTool(context, { kind: 'COMPOSITION', title: 'Synthetic examiner assessment' })
    const saved = await updatePrivateTool(context, draft.id, { expectedRevision: 1, title: draft.title, definition: {
      schemaVersion: 1, adapterVersion: '1.0.0', administration: { population: 'STUDENT', responseMode: 'TEACHER_REPORT' },
      instruction: 'Synthetic examiner assessment', blocks: [{ blockId: randomUUID(), instruction: '', source: {
        provider: 'COGNITIVE_CONFIG', kind: 'COGNITIVE', versionId: config.id, contentHash: source.contentHash, profile: 'standard',
        artifactHash: preview.artifactHash, selectedBinding: source.selectedBinding,
      } }],
    } })
    const fixed = await freezePrivateTool(context, draft.id, { expectedRevision: saved.revision, expectedContentHash: saved.contentHash })
    if (!('runtime' in fixed) || !fixed.runtime) throw new Error('Exact native composition must seal')
    await addPrivateCompositionRunTrack({ organizationId, runId: f.runId, actorUserId: f.managerUserId,
      parent: { kind: 'SCHOOL_ACTIVITY', id: f.workflow.id } }, {
      expectedVersion: f.expectedVersion, privateComposition: { versionId: fixed.id, contentHash: fixed.contentHash },
      subjectSelector: { kind: 'MEMBERSHIP_IDS', membershipIds: [f.subjectMembershipId] },
      respondentSelector: { kind: 'MEMBERSHIP_IDS', membershipIds: [f.participantMembershipId] }, targetPolicy: { mode: 'HOMEROOM_TEACHER' },
    })
    await f.open()
    await f.publish()
    const [execution] = await f.executions()
    expect(execution).toBeDefined()
    const [assignment] = await db.$queryRaw<Array<{ id: string; consentId: string }>>`
      SELECT a.id,a.consent_id AS "consentId" FROM assessment_run_executions e JOIN relational_assessment_assignments a ON a.id=e.relational_assignment_id
      WHERE e.id=${execution.id}`
    const path = '/organizations/' + organizationId + '/activities/' + f.workflow.id + '/runs/' + f.runId + '/executions/' + execution.id
    const choices = '/cognitive-ability/participation'
    const command = { action: 'ACCEPT', consentVersion: cognitiveAbilitySchoolConsentVersion }
    const wrongScope = path.replace(organizationId, randomUUID())
    expect((await request(studentId, choices)).data?.items).toEqual([expect.objectContaining({ role: 'STUDENT', status: 'PENDING', subjectLabel: null })])
    expect((await request(parent.id, choices)).data?.items).toEqual([expect.objectContaining({ role: 'GUARDIAN', status: 'PENDING', subjectLabel: expect.any(String) })])
    expect((await request(stranger.id, choices)).data?.items).toEqual([])
    expect((await request(stranger.id, path + choices, command)).status).toBe(404)
    expect((await request(examinerId, path + choices, command)).status).toBe(404)
    expect((await request(studentId, wrongScope + choices, command)).status).toBe(404)
    expect((await request(examinerId, path + '/consent/accept', {})).status).toBe(200)
    expect((await request(examinerId, path + '/start', {})).status).toBe(403)
    expect(await db.compositeAssessmentAttempt.count({ where: { assignmentRef: assignment.id } })).toBe(0)
    const claims = await db.$queryRaw<unknown[]>`SELECT id FROM assessment_run_execution_start_claims WHERE execution_id=${execution.id}`
    expect(claims).toEqual([])
    for (const actor of [studentId, parent.id, parent.id]) {
      const opted = await request(actor, path + choices, command)
      expect(opted.status, opted.message).toBe(200)
      expect(opted.data).toEqual({ status: 'ACCEPTED' })
    }
    const evidence = await db.assessmentAttemptConsent.findMany({ where: { purpose: cognitiveAbilitySchoolConsentPurpose(assignment.id) } })
    expect(evidence).toHaveLength(2)
    const assent = evidence.find(row => row.respondentUserId === studentId)!
    const guardian = evidence.find(row => row.respondentUserId === parent.id)!
    const observer = await db.assessmentAttemptConsent.findUniqueOrThrow({ where: { priorConsentId: assignment.consentId } })
    const compositeId = fixed.runtime.compositeId
    const unit = await db.compositeAssessmentItem.findFirstOrThrow({ where: { compositeAssessmentId: compositeId, type: 'COGNITIVE' } })
    const selection = { productId: 'ENMR', variant: 'choice', ageBand: 'A1', form: form.role } as const
    const battery = selectCognitiveAbilityBattery(selection)
    const formBody = { bankVersion, practiceItemIds: [...form.practiceItemIds], itemIds: [...form.orderedItemIds],
      permutation: form.orderedItemIds.map((_, i) => i), optionsPermutation: Object.entries(form.optionsPermutation).map(([itemId, optionIds]) =>
        ({ itemId, optionIds: [...optionIds], permutation: optionIds.map((_, i) => i) })) }
    const file = { fileId: 'test-private-matrix.json', sha256: materialSha256 }
    const payload = { organizationId, recipientId: f.managerUserId, compositeId, assignmentId: assignment.id, subjectId: studentId, examinerId,
      schemaVersion: 1, entryType: 'SCHOOL', status: 'PUBLISHED', selection, batteryVersion: battery.batteryVersion,
      blueprintHash: battery.blueprintHash, expertReviewHash: canonicalHash('synthetic'), reviewFrom: starts, reviewUntil: ends,
      purpose: 'EDUCATIONAL_USE', ageMonths: 90, ageVerifiedMonth: new Date().toISOString().slice(0, 7), deviceMode: 'DESKTOP', locale: 'zh-CN',
      consent: { version: cognitiveAbilitySchoolConsentVersion, hash: assent.consentHash, assentConsentId: assent.id,
        guardianConsentId: guardian.id, guardianHash: guardian.consentHash, observerConsentHash: observer.consentHash },
      slots: [{ itemId: unit.id, slotKey: 'R01', profileArtifactHash: preview.artifactHash, ...formBody,
        formVersion: { ...identity(form.formId), sha256: cognitiveAbilityFormDigest(formBody) }, rubricVersion: null,
        bankFiles: [file], rightsApproval: { reviewKey: 'test-only', reviewVersion: '1.0.0', bankVersion, uses: ['EDUCATIONAL_USE'],
          entryTypes: ['SCHOOL'], locales: ['zh-CN'], validFrom: starts, validUntil: ends,
          reviewedFiles: [{ ...file, evidenceSha256: canonicalHash('synthetic') }] },
      }],
    }
    await writeFile(join(directory, 'school-' + assignment.id + '.json'), JSON.stringify({ payload,
      signature: sign(null, cognitiveAbilityEducationReviewSigningBytes(payload), keys.privateKey).toString('base64url') }))
    const denied = await request(studentId, path + '/start', {})
    expect(denied.status).toBe(404)
    const started = await request(examinerId, path + '/start', {})
    expect(started.status, started.message).toBe(200)
    expect(started.data).toMatchObject({ state: 'STARTED', runtimeBindingRef: expect.any(String) })
    const attemptId = started.data.runtimeBindingRef, attemptPath = '/composite-attempts/' + attemptId
    const attempt = await db.compositeAssessmentAttempt.findUniqueOrThrow({ where: { id: attemptId } })
    expect(attempt).toMatchObject({ subjectUserId: studentId, respondentUserId: examinerId, consentId: observer.id })
    const plan = await loadCompositePublicationPlan(attempt.publicationHash!)
    expect(plan.slots[0]).toMatchObject({ sessionSnapshot: { cognitiveAbilityBinding: { assessorMode: 'EXAMINER',
      schoolParticipation: { consentId: assent.id, consentHash: assent.consentHash }, guardianConsent: { consentId: guardian.id } } } })
    const view = await request(examinerId, attemptPath + '?view=current-unit')
    expect(view.status, view.message).toBe(200)
    expect(JSON.stringify(view.data)).not.toContain(assent.id)
    const checkpointPath = attemptPath + '/v2/cognitive-ability/' + plan.slots[0].slotKey
    const initial = await request(examinerId, checkpointPath, { attemptEpoch: 1, expectedRevision: 0, action: { type: 'start' } })
    expect(initial.status, initial.message).toBe(200)
    const withdrawn = await request(studentId, path + choices, { ...command, action: 'WITHDRAW' })
    const stopped = await request(examinerId, checkpointPath, { attemptEpoch: 1, expectedRevision: initial.data.revision, action: { type: 'refresh' } })
    expect(stopped.status, stopped.message).toBe(403)
    expect(withdrawn.data).toEqual({ status: 'WITHDRAWN' })
    expect((await request(studentId, path + choices, command)).status).toBe(403)
    expect((await request(studentId, choices)).data?.items[0]).toMatchObject({ status: 'WITHDRAWN', canAccept: false, canWithdraw: false })
    expect((await request(decliningGuardian.id, path + choices, { ...command, action: 'DECLINE' })).data).toEqual({ status: 'WITHDRAWN' })
    expect((await request(decliningGuardian.id, path + choices, command)).status).toBe(403)
    await retireCognitiveConfig(config.id, systemId)
    expect((await request(parent.id, choices)).data?.items[0]).toMatchObject({ status: 'ACCEPTED', canWithdraw: true })
    expect((await request(parent.id, path + choices, { ...command, action: 'WITHDRAW' })).data).toEqual({ status: 'WITHDRAWN' })

  }, 75_000)
})
