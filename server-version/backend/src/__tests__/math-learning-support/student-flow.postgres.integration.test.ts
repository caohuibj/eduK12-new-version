import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import express, { type ErrorRequestHandler } from 'express'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '../../config/database'
import { mathSupportSchoolRouter } from '../../modules/math-learning-support/school.routes'
import { getMathSupportExposure, listMathSupportProfiles, mathSupportManifestHash } from '../../modules/math-learning-support/catalog'
import { loadMathCoreBank } from '../../modules/math-learning-support/core-materials'
import { generateToken } from '../../utils/jwt'
import { SCHOOL_AUTH_COOKIE_NAME } from '../../utils/authCookies'
import { UserRole } from '../../types'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url && process.env.MATH_SUPPORT_PRIVATE_BANK_DIRECTORY ? describe : describe.skip

suite('School math support assignment through student report in PostgreSQL', () => {
  const teacher = { id: randomUUID(), role: UserRole.TEACHER }
  const pupil = { id: randomUUID(), role: UserRole.STUDENT }
  const parent = { id: randomUUID(), role: UserRole.PARENT }
  const outsider = { id: randomUUID(), role: UserRole.STUDENT }
  const schoolId = randomUUID(), gradeId = randomUUID(), classId = randomUUID(), periodId = randomUUID()
  const retentionPolicyId = randomUUID(), membershipId = randomUUID(), relationshipId = randomUUID()
  const schoolPath = '/api/campus/math-support'
  let server: ReturnType<ReturnType<typeof express>['listen']>
  let base: string
  const name = (id: string) => 'math-support-e2e-' + id

  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    await prisma.user.createMany({ data: [teacher, pupil, parent, outsider].map(actor => ({
      id: actor.id, username: name(actor.id), role: actor.role, passwordHash: 'synthetic',
      accountDomain: 'SCHOOL', mustChangePassword: false, tokenVersion: 0,
    })) })
    await prisma.organization.create({ data: { id: schoolId, name: '合成数学学习支持试点', productDomain: 'SCHOOL', createdByUserId: teacher.id } })
    await prisma.educationProductEntitlement.create({ data: {
      organizationId: schoolId, product: 'HUISCHOOL', status: 'ACTIVE', grantedByUserId: teacher.id,
    } })
    await prisma.organizationMembership.create({ data: { id: membershipId, organizationId: schoolId, userId: teacher.id } })
    await prisma.organizationPersonaGrant.create({ data: {
      id: randomUUID(), membershipId, organizationId: schoolId, persona: 'TEACHER', grantedByUserId: teacher.id,
    } })
    await prisma.$executeRaw`
      INSERT INTO organization_units (id, organization_id, unit_kind, name, parent_unit_id)
      VALUES (${gradeId}, ${schoolId}, 'GRADE', '学前班', NULL), (${classId}, ${schoolId}, 'CLASS', '合成学前班', ${gradeId})
    `
    await prisma.$executeRaw`
      INSERT INTO organization_staff_class_assignments (id, organization_id, membership_id, class_unit_id, staff_role)
      VALUES (${randomUUID()}, ${schoolId}, ${membershipId}, ${classId}, 'HOMEROOM')
    `
    await prisma.campusClassAdmission.create({ data: { organizationId: schoolId, classUnitId: classId, status: 'APPROVED' } })
    const eligibility = await prisma.campusStudentEligibility.create({ data: {
      id: randomUUID(), organizationId: schoolId, classUnitId: classId, studentNoDigest: randomUUID(), rosterVersion: 1, claimedUserId: pupil.id,
    } })
    await prisma.campusStudentEnrollment.create({ data: {
      userId: pupil.id, organizationId: schoolId, classUnitId: classId, status: 'APPROVED', rosterVersion: 1, eligibilityId: eligibility.id,
    } })
    await prisma.parentStudentRelationship.create({ data: {
      id: relationshipId, parentUserId: parent.id, studentUserId: pupil.id, status: 'ACTIVE',
      approvedAt: new Date(), approvedByUserId: teacher.id,
    } })
    const dayMs = 86_400_000
    const today = new Date()
    await prisma.mathSupportPeriod.create({ data: {
      id: periodId, schoolId, label: '合成施测周期', startsOn: new Date(today.getTime() - dayMs * 2),
      endsOn: new Date(today.getTime() + dayMs * 7),
    } })
    await prisma.mathSupportRetentionPolicy.create({ data: {
      id: retentionPolicyId, schoolId, version: 1, label: '合成试测', retentionDays: 30, notice: '仅用于隔离测试。',
    } })
    vi.stubEnv('MATH_SUPPORT_SCHOOL_PILOT_GRANTS', '[]')
    const app = express().use(express.json()).use(schoolPath, mathSupportSchoolRouter)
    app.use(((error, _req, res, _next) => {
      res.status(500).json({ error: error instanceof Error ? error.message : String(error) })
    }) as ErrorRequestHandler)
    server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('No integration port')
    base = 'http://127.0.0.1:' + address.port + schoolPath
  }, 30_000)

  afterAll(async () => {
    vi.unstubAllEnvs()
    if (server) await new Promise<void>(resolve => server.close(() => resolve()))
  })

  async function request(actor: typeof pupil, path: string, body?: unknown, method?: string, headers: Record<string, string> = {}) {
    const token = generateToken({ userId: actor.id, username: name(actor.id), role: actor.role, tokenVersion: 0,
      accountDomain: 'SCHOOL', mfaVerifiedAt: Math.floor(Date.now() / 1_000) })
    const reply = await fetch(base + path, { method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: { Cookie: SCHOOL_AUTH_COOKIE_NAME + '=' + token, 'Content-Type': 'application/json',
        'Idempotency-Key': randomUUID(), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { code: reply.status, json: await reply.json() }
  }

  function expectOk(result: Awaited<ReturnType<typeof request>>, code = 200) {
    expect(result.code, JSON.stringify(result.json)).toBe(code)
    return result.json.data
  }

  it('accepts a frozen school case, starts only with both consents, then materializes revision 1 from one FINAL', async () => {
    const episode = expectOk(await request(teacher, '/episodes', {
      subjectStudentId: pupil.id, classId, periodId, band: 'K', purpose: 'COMPREHENSIVE',
      responsibleActorId: teacher.id, retentionPolicyId,
    }), 201)
    const episodePath = '/episodes/' + episode.id
    const profile = listMathSupportProfiles().find(row => row.band === 'K' && row.form === episode.form)!
    const frozen = expectOk(await request(teacher, episodePath + '/compile', {
      protocolKey: profile.protocolKey, form: profile.form, ageMonths: 60, accommodations: { neutralReadAloud: true, inputMode: 'SELF' },
      knowledgeStates: Object.fromEntries(profile.studentSegments.flat().map(id => [getMathSupportExposure(id)!.confirmationKey, 'TAUGHT'])),
    }, 'POST', { 'If-Match': '1' }))
    const assignment = { snapshotHash: frozen.snapshotHash, permittedRespondents: { parentIds: [] } }
    const assignHeaders = { 'If-Match': '2', 'Idempotency-Key': randomUUID() }
    const firstAssignment = await request(teacher, episodePath + '/assign', assignment, 'POST', assignHeaders)
    expect(firstAssignment.json.code).toBe('MATH_SUPPORT_PILOT_ADMISSION_REQUIRED')
    vi.stubEnv('MATH_SUPPORT_SCHOOL_PILOT_GRANTS', JSON.stringify([{
      schoolId, manifestHash: mathSupportManifestHash, bands: ['K'], expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    }]))
    const assigned = expectOk(await request(teacher, episodePath + '/assign', assignment, 'POST', assignHeaders))
    expect(expectOk(await request(teacher, episodePath + '/assign', assignment, 'POST', assignHeaders))).toEqual(assigned)
    expect(assigned.assignmentIds).toHaveLength(1)
    expect(expectOk(await request(outsider, '/my-work'))).toEqual({ assignments: [], guardianCases: [] })
    expect(expectOk(await request(parent, '/my-work')).guardianCases).toMatchObject([{ episodeId: episode.id, accepted: false }])
    expect(expectOk(await request(pupil, '/my-work')).assignments).toMatchObject([{ id: assigned.assignmentIds[0], status: 'INVITED' }])
    const rolePath = '/roles/' + assigned.assignmentIds[0]
    const reportPath = episodePath + '/report?audience=STUDENT'
    expect(await request(outsider, rolePath)).toMatchObject({ code: 404 })
    expectOk(await request(pupil, reportPath), 202)
    const role = expectOk(await request(pupil, rolePath))
    expect((await request(pupil, rolePath + '/start', {})).json.code).toBe('MATH_SUPPORT_GUARDIAN_CONSENT_REQUIRED')
    const guardian = expectOk(await request(parent, episodePath + '/guardian-notice'))
    expectOk(await request(parent, episodePath + '/guardian-consent', { disclosureHash: guardian.disclosureHash, accepted: true }))
    expect((await request(pupil, rolePath + '/start', {})).json.code).toBe('MATH_SUPPORT_CONSENT_REQUIRED')
    expectOk(await request(pupil, rolePath + '/consent', { disclosureHash: role.notice.disclosureHash, accepted: true }))
    const started = expectOk(await request(pupil, rolePath + '/start', {}))
    expect(expectOk(await request(pupil, rolePath + '/start', {})).attemptId).toBe(started.attemptId)
    const runtime = '/composite-attempts/' + started.attemptId + '/v2'
    expect(await request(outsider, runtime + '/whole')).toMatchObject({ code: 404 })
    const page = expectOk(await request(pupil, runtime + '/whole'))
    const template = expectOk(await request(pupil, runtime + '/whole/template/' + page.templateHash))
    expect(template.units.map((entry: any) => entry.slotKey)).toEqual([profile.contextForm, ...profile.studentSegments.flat(), profile.endForm])

    let revision = 0
    const bank = loadMathCoreBank()
    for (const slot of template.units.filter((entry: any) => entry.unitType === 'COGNITIVE')) {
      const items = bank.get(slot.slotKey)!
      const step = async (command?: object) => {
        const response = expectOk(await request(pupil, runtime + '/learning/' + slot.slotKey, {
          attemptEpoch: 1, expectedRevision: revision,
          action: command ? { type: 'commit', command } : { type: 'start' },
        }))
        revision = response.revision
        return response
      }
      await step()
      await step({ kind: 'practice' })
      for (const item of items.practice) {
        await step({ kind: 'answer', itemId: item.item_id, choice: item.answer_key })
        await step({ kind: 'next' })
      }
      let next = await step({ kind: 'beginFormal' })
      for (const item of items.items) {
        expect(next.view.item.itemId).toBe(item.item_id)
        expect(next.view).not.toHaveProperty('feedback')
        next = await step({ kind: 'answer', itemId: item.item_id, choice: item.answer_key })
      }
      expect(next.status).toBe('LOCKED')
    }
    const context = template.units[0]
    const goal = context.items.find((item: any) => item.id.endsWith(':learning_goal'))
    const submit = { attemptEpoch: started.attemptEpoch, submissionId: randomUUID(),
      publicationHash: started.publicationHash, slotSetHash: template.slotSetHash, units: {
        [context.slotKey]: { unitType: 'FORM_SECTION', definitionHash: context.definitionHash,
          answers: [{ formItemId: goal.id, value: ['confidence'] }] },
      },
    }
    expectOk(await request(pupil, runtime + '/whole/submit', submit))
    expect(expectOk(await request(pupil, runtime + '/whole/submit', submit)).replayed).toBe(true)
    const linked = await prisma.mathSupportRoleLink.findUniqueOrThrow({ where: { id: assigned.assignmentIds[0] } })
    const finals = await prisma.compositeAttemptFinal.findMany({ where: { attemptId: started.attemptId } })
    expect(finals).toHaveLength(1)
    expect(finals[0].feedbackCipher).toBeTruthy()
    expect(linked).toMatchObject({ status: 'FINAL', sourceFinalEpoch: 1, sourceHash: finals[0].factsHash })
    const ready = expectOk(await request(pupil, reportPath))
    expect(ready.generatedAt).toBe(finals[0].completedAt.toISOString())
    expect(ready.report).toMatchObject({ audience: 'STUDENT', revision: 1, primaryActionIds: ['math_student_efficacy'] })
    expect(ready.report.cards.filter((card: any) => card.type === 'task').map((card: any) => card.metric))
      .toEqual(Array.from({ length: 2 }, () => ({ value: 1, unit: 'ratio', validN: 8, plannedN: 8, quality: 'complete' })))
    expect(JSON.stringify(ready)).not.toMatch(/rawResponses|answer_key|typedValues/)
    expect(expectOk(await request(pupil, reportPath + '&revision=1'))).toEqual(ready)
    expect(await request(parent, reportPath)).toMatchObject({ code: 404 })
    await prisma.parentStudentRelationship.update({ where: { id: relationshipId }, data: { status: 'REVOKED', revokedAt: new Date() } })
    expect(await request(pupil, reportPath)).toMatchObject({ code: 404 })
  }, 45_000)
})
