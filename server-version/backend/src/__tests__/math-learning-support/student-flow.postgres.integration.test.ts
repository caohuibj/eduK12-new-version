import { setTimeout as delay } from 'node:timers/promises'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { unlink } from 'node:fs/promises'
import JSZip from 'jszip'
import express, { type ErrorRequestHandler } from 'express'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '../../config/database'
import { mathSupportSchoolRouter } from '../../modules/math-learning-support/school.routes'
import { getMathSupportExposure, listMathSupportProfiles, mathSupportManifestHash } from '../../modules/math-learning-support/catalog'
import { decodeCompositeFinalFacts, decodeCompositeFinalRaw } from '../../modules/assessment-runtime/composite-final.codec'
import { getMathSupportScaleDraft } from '../../modules/math-learning-support/scale-materials'
import { mathSupportMissingResponseValue } from '../../modules/math-learning-support/scale-responses'
import { hasMathSupportClassSharing } from '../../modules/math-learning-support/class-sharing.service'
import { loadMathLearningBank } from '../../modules/math-learning-support/learning-materials'
import { loadMathSituationModule } from '../../modules/math-learning-support/situation-materials'
import { loadMathCoreBank } from '../../modules/math-learning-support/core-materials'
import { validateStorageKey } from '../../services/exportArtifactService'
import { generateToken } from '../../utils/jwt'
import { SCHOOL_AUTH_COOKIE_NAME } from '../../utils/authCookies'
import { UserRole } from '../../types'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'

vi.mock('../../config/queue', () => ({
  exportQueue: { getJob: vi.fn(async () => null), add: vi.fn(async () => undefined) },
}))

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url && process.env.MATH_SUPPORT_PRIVATE_BANK_DIRECTORY ? describe : describe.skip

suite('School math support assignment through student report in PostgreSQL', () => {
  const teacher = { id: randomUUID(), role: UserRole.TEACHER }
  const pupil = { id: randomUUID(), role: UserRole.STUDENT }
  const secondPupil = { id: randomUUID(), role: UserRole.STUDENT }
  const parent = { id: randomUUID(), role: UserRole.PARENT }
  const secondParent = { id: randomUUID(), role: UserRole.PARENT }
  const outsider = { id: randomUUID(), role: UserRole.STUDENT }
  const schoolId = randomUUID(), gradeId = randomUUID(), classId = randomUUID(), periodId = randomUUID()
  const retentionPolicyId = randomUUID(), membershipId = randomUUID(), relationshipId = randomUUID()
  const schoolPath = '/api/campus/math-support'
  let server: ReturnType<ReturnType<typeof express>['listen']>
  let base: string
  const name = (id: string) => 'math-support-e2e-' + id

  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    await prisma.user.createMany({ data: [teacher, pupil, secondPupil, parent, secondParent, outsider].map(actor => ({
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
    for (const student of [pupil, secondPupil]) {
      const eligibility = await prisma.campusStudentEligibility.create({ data: {
        id: randomUUID(), organizationId: schoolId, classUnitId: classId, studentNoDigest: randomUUID(), rosterVersion: 1, claimedUserId: student.id,
      } })
      await prisma.campusStudentEnrollment.create({ data: {
        userId: student.id, organizationId: schoolId, classUnitId: classId, status: 'APPROVED', rosterVersion: 1, eligibilityId: eligibility.id,
      } })
    }
    await prisma.parentStudentRelationship.createMany({ data: [parent, secondParent].map(caregiver => ({
      id: caregiver === parent ? relationshipId : randomUUID(),
      parentUserId: caregiver.id, studentUserId: pupil.id, status: 'ACTIVE',
      approvedAt: new Date(), approvedByUserId: teacher.id,
    })) })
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

  function schoolFetch(actor: typeof pupil, path: string, body?: unknown, method?: string, headers: Record<string, string> = {}) {
    const token = generateToken({ userId: actor.id, username: name(actor.id), role: actor.role, tokenVersion: 0,
      accountDomain: 'SCHOOL', mfaVerifiedAt: Math.floor(Date.now() / 1_000) })
    return fetch(base + path, { method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: { Cookie: SCHOOL_AUTH_COOKIE_NAME + '=' + token, 'Content-Type': 'application/json',
        'Idempotency-Key': randomUUID(), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  }

  async function request(actor: typeof pupil, path: string, body?: unknown, method?: string, headers: Record<string, string> = {}) {
    const reply = await schoolFetch(actor, path, body, method, headers)
    return { code: reply.status, json: await reply.json() }
  }

  function expectOk(result: Awaited<ReturnType<typeof request>>, code = 200) {
    expect(result.code, JSON.stringify(result.json)).toBe(code)
    return result.json.data
  }

  async function completeCoreUnits(actor: typeof pupil, runtime: string, units: Array<{ slotKey: string; unitType: string }>) {
    let revision = 0
    const bank = loadMathCoreBank()
    for (const slot of units.filter(entry => entry.unitType === 'COGNITIVE')) {
      const items = bank.get(slot.slotKey)!
      const step = async (command?: object) => {
        const response = expectOk(await request(actor, runtime + '/learning/' + slot.slotKey, {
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
  }

  async function lockSituation(actor: typeof pupil, runtime: string, template: any, selections: Record<string, string>) {
    const slot = template.units.find((unit: any) => unit.unitType === 'SITUATIONAL')
    expect(slot).toBeTruthy()
    expect(JSON.stringify(slot)).not.toMatch(/expertKey|correct_option|rationale|structural_code/)
    const projected = await request(actor, runtime + '/checkpoint', {
      attemptEpoch: 1, expectedRevision: 0, drafts: {},
      lockUnit: { slotKey: slot.slotKey, unit: { unitType: 'SITUATIONAL', itemId: slot.itemId, responses: selections } },
    }, 'PUT')
    expectOk(projected)
    return slot
  }

  function situationAnswers(slot: any, teacherCase?: string) {
    const answers: Record<string, string> = {}
    for (const scene of slot.definition.scenes) {
      for (const channel of scene.channels) {
        const id = scene.sceneKey + ':' + channel.channelKey
        if (channel.channelKey === 'choice' && teacherCase) answers[id] = teacherCase
        else if (channel.responseType === 'SINGLE_CHOICE') answers[id] = 'rating_0'
        else if (channel.showWhenAll) answers[id] = '可以先听孩子讲讲自己怎么看。'
      }
    }
    return answers
  }

  it('preserves original cognitive configuration and safely skips unavailable optional sources', async () => {
    const created = expectOk(await request(teacher, '/episodes', {
      subjectStudentId: pupil.id, classId, periodId, band: 'K', purpose: 'TARGETED', responsibleActorId: teacher.id, retentionPolicyId,
    }), 201)
    const episodePath = '/episodes/' + created.id
    const profile = listMathSupportProfiles().find(row => row.band === 'K' && row.form === created.form)!
    const sourceId = 'existing_symbolquantity'
    const exposure = getMathSupportExposure(sourceId)!.confirmationKey
    const selection = { protocolKey: profile.protocolKey, form: created.form, ageMonths: 60,
      knowledgeStates: { [exposure]: 'TAUGHT' }, optionalStudentTools: [sourceId],
      accommodations: { neutralReadAloud: true, inputMode: 'POINT_AND_RECORDER' } }
    const compile = (revision: number, extra = {}) => request(teacher, episodePath + '/compile',
      { ...selection, ...extra }, 'POST', { 'If-Match': String(revision) })
    const unavailable = expectOk(await compile(1))
    expect(unavailable.roleSlots.STUDENT).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: sourceId, state: 'SOURCE_ADMISSION_PENDING', skippable: true }),
    ]))
    const omitted = expectOk(await compile(2, { skipUnavailableSources: [sourceId] }))
    expect(omitted.roleSlots.STUDENT).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: sourceId, state: 'NOT_ADMINISTERED', reason: 'SOURCE_ADMISSION_UNAVAILABLE' }),
    ]))
    const { cognitiveSeeds } = await import('../../modules/cognitive/generated/seeds')
    const { publishCognitiveConfig } = await import('../../modules/cognitive/release.service')
    const { issueAdminContentRoot } = await import('../../modules/measurement-content/admin-authority.service')
    const { educationPublicSourceKey } = await import('../../modules/education-tools/public-source.identity')
    const { getContentRelease } = await import('../../modules/measurement-content/repository')
    const publisher = await prisma.user.create({ data: { username: name(randomUUID()), passwordHash: '!synthetic-no-login',
      role: 'STUDENT', accountDomain: 'TRAINING', platformRole: 'SYSTEM_ADMIN' } })
    await prisma.organizationPersonaGrant.create({ data: { id: randomUUID(), membershipId, organizationId: schoolId,
      persona: 'COUNSELOR', grantedByUserId: publisher.id } })
    await prisma.organizationCapabilityGrant.create({ data: { id: randomUUID(), membershipId, organizationId: schoolId,
      capability: 'PSYCHOLOGY_STAFF', grantedByUserId: publisher.id } })
    const seed = cognitiveSeeds.find(row => row.testType === 'symbolquantity' && row.configVersion === '1.0.0')!
    const config = await prisma.cognitiveTestConfig.upsert({
      where: { testType_configVersion: { testType: seed.testType, configVersion: seed.configVersion } }, update: {},
      create: { ...seed, config: seed.config as import('@prisma/client').Prisma.InputJsonValue, accessPolicy: 'OPEN' },
    })
    const published = config.status === 'PUBLISHED' && config.measurementReleaseId
      ? config : await publishCognitiveConfig(config.id, publisher.id)
    const measurement = await getContentRelease(prisma, published.measurementReleaseId!)
    await issueAdminContentRoot(publisher.id, { tokenVersion: publisher.tokenVersion, adminSessionId: randomUUID(),
      adminVerifiedAt: Math.floor(Date.now() / 1_000) }, {
      requestId: randomUUID(), expectedVersion: 0, reason: 'Synthetic School native task authority',
      grant: { subjectId: teacher.id, scope: { product: 'SCHOOL', scopeKind: 'ORGANIZATION', scopeId: schoolId,
        resourceKind: 'material', resourceKeys: [educationPublicSourceKey({ kind: 'COGNITIVE_CONFIG', id: published.id, hash: measurement!.contentHash })] },
        capabilities: ['material.use'], delegableCapabilities: [], remainingDelegationDepth: 0,
        validFrom: '2020-01-01T00:00:00Z', expiresAt: '2090-01-01T00:00:00Z' },
    })
    const admitted = expectOk(await compile(3))
    expect(admitted.roleSlots.STUDENT).toEqual(expect.arrayContaining([expect.objectContaining({ id: sourceId, state: 'READY_TO_RESOLVE' })]))
    const initialPilot = process.env.MATH_SUPPORT_SCHOOL_PILOT_GRANTS
    vi.stubEnv('MATH_SUPPORT_SCHOOL_PILOT_GRANTS', JSON.stringify([{
      schoolId, manifestHash: mathSupportManifestHash, bands: ['K'], expiresAt: '2090-01-01T00:00:00Z',
    }]))
    try {
      const assigned = expectOk(await request(teacher, episodePath + '/assign', { snapshotHash: admitted.snapshotHash }, 'POST', { 'If-Match': '4' }))
      const saved = await prisma.mathSupportRoleLink.findUniqueOrThrow({ where: { id: assigned.assignmentIds[0] } })
      const { loadCompositePublicationPlan } = await import('../../modules/assessment-runtime/composite-publication-plan')
      const plan = await loadCompositePublicationPlan(saved.publicationHash)
      expect(plan.slots.find(slot => slot.slotKey === sourceId)).toMatchObject({
        testType: 'symbolquantity', profile: 'standard', mathSupportReusedCognitive: { configId: config.id, sourceHash: measurement!.contentHash },
        sessionSnapshot: { configVersion: '1.0.0', config: { totalTrials: 32, report: { reportVersion: '3.0.0', referenceMode: 'none' } } },
      })
    } finally {
      vi.stubEnv('MATH_SUPPORT_SCHOOL_PILOT_GRANTS', initialPilot)
    }
  }, 60_000)

  it('accepts a frozen school case, starts only with both consents, then materializes revision 1 from one FINAL', async () => {
    const episode = expectOk(await request(teacher, '/episodes', {
      subjectStudentId: pupil.id, classId, periodId, band: 'K', purpose: 'COMPREHENSIVE',
      responsibleActorId: teacher.id, retentionPolicyId,
    }), 201)
    const episodePath = '/episodes/' + episode.id
    const profile = listMathSupportProfiles().find(row => row.band === 'K' && row.form === episode.form)!
    const selectionFor = (selected: typeof profile) => ({
      protocolKey: selected.protocolKey, form: selected.form, ageMonths: 60,
      includeParentSituations: true, includeTeacherSituations: true, accommodations: { neutralReadAloud: true, inputMode: 'SELF' },
      knowledgeStates: Object.fromEntries(selected.studentSegments.flat().map(id => [getMathSupportExposure(id)!.confirmationKey, 'TAUGHT'])),
    })
    const frozen = expectOk(await request(teacher, episodePath + '/compile', selectionFor(profile), 'POST', { 'If-Match': '1' }))
    const assignment = { snapshotHash: frozen.snapshotHash, permittedRespondents: { parentIds: [parent.id, secondParent.id], teacherObserverId: teacher.id, teacherClassId: teacher.id } }
    const assignHeaders = { 'If-Match': '2', 'Idempotency-Key': randomUUID() }
    const planningClasses = '/planning/schools/' + schoolId + '/classes'
    expect((await request(parent, planningClasses)).code).toBe(404)
    expect(expectOk(await request(teacher, planningClasses)).classes).toContainEqual({ id: classId, label: '学前班 · 合成学前班', band: 'K' })
    const scopedPlanning = '/planning/classes/' + classId
    const planning = expectOk(await request(teacher, scopedPlanning))
    expect(planning).toMatchObject({ band: 'K',
      students: expect.arrayContaining([expect.objectContaining({ id: pupil.id })]),
      teachers: expect.arrayContaining([expect.objectContaining({ id: teacher.id })]),
      periods: expect.arrayContaining([expect.objectContaining({ id: periodId })]),
      policies: expect.arrayContaining([expect.objectContaining({ id: retentionPolicyId })]),
    })
    expect(planning.profiles.map((entry: { form: string }) => entry.form).sort()).toEqual(['A', 'B'])
    const pupilPlanning = expectOk(await request(teacher, scopedPlanning + '/students/' + pupil.id))
    expect(pupilPlanning.guardians.map((entry: { id: string }) => entry.id).sort()).toEqual([parent.id, secondParent.id].sort())
    expect((await request(teacher, scopedPlanning + '/students/' + randomUUID())).code).toBe(404)
    const archivedDraft = expectOk(await request(teacher, episodePath + '/planning-view'))
    expect(archivedDraft).toMatchObject({ snapshotHash: frozen.snapshotHash,
      configuration: { ageMonths: 60, knowledgeStates: expect.any(Object) } })
    const firstAssignment = await request(teacher, episodePath + '/assign', assignment, 'POST', assignHeaders)
    expect(firstAssignment.json.code).toBe('MATH_SUPPORT_PILOT_ADMISSION_REQUIRED')
    vi.stubEnv('MATH_SUPPORT_SCHOOL_PILOT_GRANTS', JSON.stringify([{
      schoolId, manifestHash: mathSupportManifestHash, bands: ['K'], expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    }]))
    const assigned = expectOk(await request(teacher, episodePath + '/assign', assignment, 'POST', assignHeaders))
    expect(expectOk(await request(teacher, episodePath + '/assign', assignment, 'POST', assignHeaders))).toEqual(assigned)
    expect(assigned.assignmentIds).toHaveLength(4)
    expect(expectOk(await request(outsider, '/my-work'))).toEqual({ assignments: [], guardianCases: [] })
    expect(expectOk(await request(parent, '/my-work')).guardianCases).toEqual(expect.arrayContaining([expect.objectContaining({ episodeId: episode.id, accepted: false })]))
    expect(expectOk(await request(pupil, '/my-work')).assignments).toEqual(expect.arrayContaining([expect.objectContaining({ id: assigned.assignmentIds[0], status: 'INVITED' })]))
    const rolePath = '/roles/' + assigned.assignmentIds[0]
    const reportPath = episodePath + '/report?audience=STUDENT'
    const classroomPath = '/class-contexts/' + assigned.classContextId
    const classroomReportPath = classroomPath + '/report'
    const classDetail = expectOk(await request(teacher, classroomPath))
    expect(classDetail).toMatchObject({ role: 'TEACHER_CLASS', waitingForGuardian: false, consentAccepted: false })
    expect(classDetail).not.toHaveProperty('episodeId')
    expect(await request(parent, classroomPath)).toMatchObject({ code: 404 })
    expectOk(await request(teacher, classroomReportPath), 202)
    expect((await request(teacher, classroomPath + '/start', {})).json.code).toBe('MATH_SUPPORT_CONSENT_REQUIRED')
    expectOk(await request(teacher, classroomPath + '/consent', { disclosureHash: classDetail.notice.disclosureHash, accepted: true }))
    const classStarted = expectOk(await request(teacher, classroomPath + '/start', {}))
    expect(expectOk(await request(teacher, classroomPath + '/start', {}))).toEqual(classStarted)
    const classAttempt = await prisma.compositeAssessmentAttempt.findUniqueOrThrow({ where: { id: classStarted.attemptId } })
    expect(classAttempt).toMatchObject({ subjectUserId: teacher.id, respondentUserId: teacher.id, episodeId: null })
    const classroomRuntime = '/composite-attempts/' + classStarted.attemptId + '/v2'
    expect(await request(pupil, classroomRuntime + '/whole')).toMatchObject({ code: 404 })
    const classPage = expectOk(await request(teacher, classroomRuntime + '/whole'))
    const classTemplate = expectOk(await request(teacher, classroomRuntime + '/whole/template/' + classPage.templateHash))
    const [classForm, classScale] = classTemplate.units
    expect(classTemplate.mathSupportOpportunity).toMatchObject({ contextSlotKey: classForm.slotKey, skipValue: 0 })
    const classAnswers = { attemptEpoch: classStarted.attemptEpoch, submissionId: randomUUID(), publicationHash: classPage.publicationHash,
      slotSetHash: classPage.slotSetHash, units: {
        [classForm.slotKey]: { unitType: 'FORM_SECTION', definitionHash: classForm.definitionHash,
          answers: [
            { formItemId: classForm.slotKey + ':teaching_duration', value: 'under_2w' },
            { formItemId: classForm.slotKey + ':recent_math_lessons', value: 0 },
          ] },
      },
    }
    expect(await request(teacher, classroomRuntime + '/whole/submit', { ...classAnswers, units: { ...classAnswers.units,
      [classScale.slotKey]: { unitType: 'SCALE', definitionHash: classScale.definitionHash, answers: [] },
    } })).toMatchObject({ code: 400 })
    const classSituation = classTemplate.units.find((unit: any) => unit.unitType === 'SITUATIONAL')
    const teacherBank = loadMathSituationModule(classSituation.instrumentKey, 'K')
    const objective = teacherBank.scenes.find(scene => scene.response_type === 'single_choice')!
    await lockSituation(teacher, classroomRuntime, classTemplate, situationAnswers(classSituation, objective.correct_option_id))
    classAnswers.units[classForm.slotKey].answers[1].value = 3
    expectOk(await request(teacher, classroomRuntime + '/whole/submit', classAnswers))
    const classroomReport = expectOk(await request(teacher, classroomReportPath + '?revision=1'))
    expect(classroomReport.report).toMatchObject({ audience: 'TEACHER_CLASS', revision: 1,
      cards: expect.arrayContaining([
        { type: 'scope', text: expect.stringContaining('情境有限'), sourceRefIndices: [0] },
        expect.objectContaining({ type: 'self', text: expect.stringContaining('本次选择符合这道案例的判断依据') }),
      ]),
    })
    expect(JSON.stringify(classroomReport)).not.toContain(pupil.id)

    const secondEpisode = expectOk(await request(teacher, '/episodes', {
      subjectStudentId: secondPupil.id, classId, periodId, band: 'K', purpose: 'COMPREHENSIVE',
      responsibleActorId: teacher.id, retentionPolicyId,
    }), 201)
    const secondEpisodePath = '/episodes/' + secondEpisode.id
    const secondProfile = listMathSupportProfiles().find(row => row.band === 'K' && row.form === secondEpisode.form)!
    const secondFrozen = expectOk(await request(teacher, secondEpisodePath + '/compile', selectionFor(secondProfile), 'POST', { 'If-Match': '1' }))
    const secondAssigned = expectOk(await request(teacher, secondEpisodePath + '/assign', {
      snapshotHash: secondFrozen.snapshotHash, permittedRespondents: { teacherClassId: teacher.id },
    }, 'POST', { 'If-Match': '2' }))
    expect(secondAssigned.classContextId).toBe(assigned.classContextId)
    expect(await prisma.mathSupportClassContext.count({ where: { schoolId, classId, periodId, teacherId: teacher.id, band: 'K' } })).toBe(1)
    expect(expectOk(await request(teacher, classroomReportPath))).toEqual(classroomReport)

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

    await completeCoreUnits(pupil, runtime, template.units)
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
    const adultWork = await Promise.all([parent, secondParent, teacher].map(async actor => {
      const { assignments } = expectOk(await request(actor, '/my-work'))
      expect(assignments).toHaveLength(actor === teacher ? 2 : 1)
      if (actor === teacher) expect(assignments).toContainEqual(expect.objectContaining({
        id: assigned.classContextId, classContextId: assigned.classContextId, role: 'TEACHER_CLASS', status: 'FINAL',
      }))
      const assignment = assignments.find((item: any) => item.role !== 'TEACHER_CLASS')
      expect(assignment).toMatchObject({ episodeId: episode.id, status: 'INVITED',
        role: actor === teacher ? 'TEACHER_OBSERVER' : 'PARENT' })
      const path = '/roles/' + assignment.id
      const detail = expectOk(await request(actor, path))
      expectOk(await request(actor, path + '/consent', { disclosureHash: detail.notice.disclosureHash, accepted: true }))
      const adult = expectOk(await request(actor, path + '/start', {}))
      const url = '/composite-attempts/' + adult.attemptId + '/v2'
      const outline = expectOk(await request(actor, url + '/whole'))
      const publicTemplate = expectOk(await request(actor, url + '/whole/template/' + outline.templateHash))
      const gate = publicTemplate.mathSupportOpportunity
      expect(gate).toMatchObject({ skipValue: 'zero', limited: { value: 'one' } })
      const [form, scale] = publicTemplate.units
      expect(form.slotKey).toBe(gate.contextSlotKey)
      const contextAnswers = [{ formItemId: gate.itemId, value: actor === parent ? 'zero' : actor === teacher ? 'two_to_four' : 'one' }]
      if (actor !== teacher) contextAnswers.push({ formItemId: form.slotKey + ':caregiver_relationship', value: 'parent' })
      const draft = getMathSupportScaleDraft(scale.slotKey, 'K')
      const [dimension] = draft.dimensions
      const body = { attemptEpoch: adult.attemptEpoch, submissionId: randomUUID(), publicationHash: outline.publicationHash,
        slotSetHash: outline.slotSetHash, units: {
          [form.slotKey]: { unitType: 'FORM_SECTION', definitionHash: form.definitionHash, answers: contextAnswers },
        },
      }
      const scaleUnit = (value: number | string) => ({ unitType: 'SCALE', definitionHash: scale.definitionHash,
        answers: dimension.items.map((itemCode, i) => ({ itemCode, responseValue: i === 0 ? value : 0 })),
      })
      const situation = publicTemplate.units.find((unit: any) => unit.unitType === 'SITUATIONAL')
      if (actor !== teacher) await lockSituation(actor, url, publicTemplate, situationAnswers(situation))
      return { actor, assignment, adult, url, form, scale, dimension, body, scaleUnit, situation }
    }))
    const [withoutOpportunity, limitedOpportunity, teacherObservation] = adultWork
    expect(await request(parent, '/roles/' + limitedOpportunity.assignment.id)).toMatchObject({ code: 404 })
    for (const work of adultWork) {
      const { actor, adult, url, body, scale, form, dimension, scaleUnit, situation } = work
      const submitWithScore = (value: string | number) => request(actor, url + '/whole/submit', {
        ...body, units: { ...body.units, [scale.slotKey]: scaleUnit(value) },
      })
      const ownAudience = actor === teacher ? 'TEACHER_CASE' : 'PARENT'
      if (work === withoutOpportunity) {
        expect(await submitWithScore(0)).toMatchObject({ code: 400 })
        expectOk(await request(actor, url + '/whole/submit', body))
      } else {
        expect(await submitWithScore('0')).toMatchObject({ code: 400 })
        expectOk(await submitWithScore(0))
        expect(expectOk(await submitWithScore(0)).replayed).toBe(true)
      }
      const final = await prisma.compositeAttemptFinal.findUniqueOrThrow({ where: { attemptId_attemptEpoch: {
        attemptId: adult.attemptId, attemptEpoch: adult.attemptEpoch,
      } } })
      const own = expectOk(await request(actor, episodePath + '/report?audience=' + ownAudience)).report
      expect(own).toMatchObject({ revision: 1, audience: ownAudience })
      if (actor === parent) {
        expect(Object.keys(decodeCompositeFinalRaw(final.rawCipher, final.rawHash).units)).toEqual([form.slotKey])
        expect(own.cards).toEqual([{ type: 'scope', text: expect.stringContaining('没有相应的观察'), sourceRefIndices: [0] }])
      } else {
        const card = own.cards.find((entry: any) => entry.text.includes(dimension.label))
        expect(card).toMatchObject({ type: actor === teacher ? 'observer' : 'self',
          metric: { value: 0, validN: dimension.items.length, plannedN: dimension.items.length, quality: 'complete' } })
        if (actor === secondParent) {
          expect(own.cards[0].text).toContain('情境有限')
          const situationFact = decodeCompositeFinalFacts(final.factsCipher, final.factsHash).units[situation.slotKey]
          expect(situationFact).toMatchObject({ unitType: 'SITUATIONAL', scores: { mathSupportSituation: {
            scenes: expect.arrayContaining([expect.objectContaining({ otherWhenAllZero: true, hasOther: true,
              ratings: Array.from({ length: 4 }, () => expect.objectContaining({ value: 0 })) })]),
          } } })
          expect(own.cards.filter((card: any) => card.text.includes('本次情境选择'))).toHaveLength(3)
        }
      }
      expect(await request(actor, episodePath + '/report?audience=' + (actor === teacher ? 'PARENT' : 'TEACHER_CASE')))
        .toMatchObject({ code: 404 })
    }
    expect(await request(pupil, episodePath + '/report?audience=TEACHER_CASE')).toMatchObject({ code: 404 })
    expect(await request(secondParent, '/roles/' + teacherObservation.assignment.id)).toMatchObject({ code: 404 })
    expect(expectOk(await request(pupil, reportPath))).toEqual(ready)
    const caseSharing = episodePath + '/report-sharing'
    const parentReport = episodePath + '/report?audience=PARENT'
    const optionsFor = async (actor: typeof pupil) => (expectOk(await request(actor, caseSharing))).options
    const parentTarget = (await optionsFor(pupil)).find((option: any) => option.kind === 'STUDENT_TASKS'
      && option.recipientAssignmentId === withoutOpportunity.assignment.id)
    expect(parentTarget).toMatchObject({ sourceAssignmentId: assigned.assignmentIds[0], recipientRole: 'PARENT', allowed: false })
    expect(await request(outsider, caseSharing)).toMatchObject({ code: 404 })
    expect(await request(teacher, caseSharing)).toMatchObject({ code: 404 })
    expect((await optionsFor(secondParent)).some((option: any) => option.recipientAssignmentId === withoutOpportunity.assignment.id)).toBe(false)
    const grant = { kind: parentTarget.kind, sourceAssignmentId: parentTarget.sourceAssignmentId,
      recipientAssignmentId: parentTarget.recipientAssignmentId, allowed: true, disclosureHash: parentTarget.disclosureHash }
    const consent = (actor: typeof pupil, body: object, key = randomUUID()) =>
      request(actor, caseSharing, body, 'POST', { 'Idempotency-Key': key })
    expect(await consent(secondParent, grant)).toMatchObject({ code: 404 })
    expect(await consent(pupil, { ...grant, disclosureHash: '0'.repeat(64) })).toMatchObject({ code: 409 })
    const guardianApproval = randomUUID()
    expect(expectOk(await consent(parent, grant, guardianApproval))).toEqual({ allowed: true })
    expect(expectOk(await request(parent, parentReport)).report.revision).toBe(1)
    expect(expectOk(await consent(pupil, grant))).toEqual({ allowed: true })
    const savedRevision = await prisma.mathSupportCaseReportRevision.findUniqueOrThrow({ where: {
      recipientAssignmentId_revision: { recipientAssignmentId: withoutOpportunity.assignment.id, revision: 2 },
    } })
    expect(savedRevision.reportCipher).not.toContain('学生任务记录')
    const revised = expectOk(await request(parent, parentReport))
    expect(revised.report).toMatchObject({ revision: 2, audience: 'PARENT' })
    const sharedCards = revised.report.cards.filter((card: any) => card.text.startsWith('学生任务记录'))
    expect(sharedCards).toHaveLength(2)
    expect(sharedCards.every((card: any) => card.type === 'task')).toBe(true)
    expect(revised.ownEvidenceRefs).toEqual([withoutOpportunity.adult.attemptId + ':1'])
    expect(expectOk(await request(parent, parentReport + '&revision=2'))).toEqual(revised)
    expect(expectOk(await request(parent, parentReport + '&revision=1')).report.cards).toHaveLength(1)
    expect(await request(secondParent, parentReport + '&revision=2')).toMatchObject({ code: 404 })
    expect(expectOk(await request(secondParent, parentReport)).report.revision).toBe(1)
    expect(expectOk(await request(pupil, reportPath))).toEqual(ready)
    expect(expectOk(await consent(parent, { ...grant, allowed: false }))).toEqual({ allowed: false })
    expect(expectOk(await consent(parent, grant, guardianApproval))).toEqual({ allowed: true })
    expect(await request(parent, parentReport + '&revision=2')).toMatchObject({ code: 404 })
    expect(expectOk(await request(parent, parentReport)).report).toMatchObject({ revision: 3, cards: [
      { type: 'scope', text: expect.stringContaining('没有相应的观察') },
    ] })
    const teacherTarget = (await optionsFor(pupil)).find((option: any) => option.kind === 'STUDENT_TASKS'
      && option.recipientAssignmentId === teacherObservation.assignment.id)
    const teacherGrant = { ...grant, recipientAssignmentId: teacherTarget.recipientAssignmentId, disclosureHash: teacherTarget.disclosureHash }
    expectOk(await consent(pupil, teacherGrant))
    expectOk(await consent(parent, teacherGrant))
    const teacherCase = expectOk(await request(teacher, episodePath + '/report?audience=TEACHER_CASE'))
    expect(teacherCase.report).toMatchObject({ revision: 2, audience: 'TEACHER_CASE',
      cards: expect.arrayContaining([expect.objectContaining({ type: 'task', text: expect.stringContaining('学生任务记录') })]),
    })
    expect(teacherCase.report.cards.filter((card: any) => card.type === 'observer').length).toBeGreaterThan(0)
    expect(teacherCase.ownEvidenceRefs.every((id: string) => id === teacherObservation.adult.attemptId + ':1')).toBe(true)
    expect(expectOk(await request(pupil, reportPath))).toEqual(ready)
    const actionsPath = episodePath + '/actions'
    expect(await request(outsider, actionsPath)).toMatchObject({ code: 404 })
    const adultEvidence = teacherObservation.adult.attemptId + ':1'
    const dueAt = new Date(Date.now() + 14 * 86_400_000).toISOString()
    const proposed = { actionKey: 'math_task_quantity', ownerRole: 'STUDENT', dueAt,
      evidenceRefs: [adultEvidence], reviewerId: secondParent.id }
    const readActions = async (actor: typeof pupil) => expectOk(await request(actor, actionsPath))
    const currentRevision = String((await readActions(pupil)).episodeRevision)
    const createAction = async (actor: typeof pupil, body: object) =>
      request(actor, actionsPath, body, 'POST', { 'If-Match': String((await readActions(actor)).episodeRevision) })
    expect(await createAction(pupil, { ...proposed, reviewerId: undefined })).toMatchObject({ code: 422 })
    const actionHeaders = { 'Idempotency-Key': randomUUID(), 'If-Match': currentRevision }
    const proposals = await Promise.all([
      request(teacher, actionsPath, proposed, 'POST', actionHeaders),
      request(teacher, actionsPath, proposed, 'POST', actionHeaders),
    ])
    const action = expectOk(proposals[0], 201)
    expect(expectOk(proposals[1], 201)).toEqual(action)
    expect(action).toMatchObject({ status: 'PROPOSED', revision: 1, canDecide: false, canReview: false,
      card: { key: 'math_task_quantity', version: '1.0.0', ageAdaptation: expect.any(String) },
    })
    expect(action).not.toHaveProperty('sourceEvidenceRefs')
    const change = (actor: typeof pupil, revision: number, body: object) =>
      request(actor, '/actions/' + action.id, { revision, ...body }, 'PATCH', { 'If-Match': String(revision) })
    expect(await change(teacher, 1, { status: 'ACCEPTED' })).toMatchObject({ code: 404 })
    expect(expectOk(await change(pupil, 1, { status: 'ACCEPTED' }))).toMatchObject({ status: 'ACCEPTED', revision: 2 })
    expect(await change(pupil, 1, { status: 'IN_PROGRESS' })).toMatchObject({ code: 409 })
    expect(expectOk(await change(pupil, 2, { status: 'IN_PROGRESS' }))).toMatchObject({ status: 'IN_PROGRESS', revision: 3 })
    const ownAction = { actionKey: 'math_collect_example', ownerRole: 'STUDENT', dueAt, evidenceRefs: [] }
    const addition = expectOk(await createAction(pupil, ownAction), 201)
    expect(await createAction(pupil, ownAction)).toMatchObject({ code: 409, json: { code: 'MATH_SUPPORT_ACTION_LIMIT' } })
    expectOk(await request(pupil, '/actions/' + addition.id, { revision: 1, status: 'DECLINED' }, 'PATCH', { 'If-Match': '1' }))

    const reviewPath = '/actions/' + action.id + '/followups'
    const reviewBody = { doneCount: 0, whatHelped: '', whatWasHard: '还未安排时间。', nextChoice: 'change' }
    expect(await request(teacher, reviewPath, reviewBody, 'POST', { 'If-Match': '3' })).toMatchObject({ code: 404 })
    const review = expectOk(await request(secondParent, reviewPath, reviewBody, 'POST', { 'If-Match': '3' }), 201)
    expect(review.action).toMatchObject({ status: 'REVIEWED', revision: 4 })
    expect((await readActions(pupil)).actions.find((entry: any) => entry.id === action.id).followups)
      .toMatchObject([{ doneCount: 0, whatWasHard: '还未安排时间。', nextChoice: 'change' }])
    expect((await readActions(teacher)).actions[0].followups).toEqual([])
    expect(expectOk(await change(teacher, 4, { ownerRole: 'TEACHER', ownerId: teacher.id, reviewerId: parent.id })))
      .toMatchObject({ status: 'PROPOSED', ownerRole: 'TEACHER', revision: 5 })
    expect((await readActions(parent)).actions[0].followups).toEqual([])
    expect((await readActions(teacher)).actions[0].followups).toEqual([])
    const followupsAtRest = await prisma.mathSupportFollowUp.findMany({ where: { actionId: action.id } })
    expect(followupsAtRest).toHaveLength(1)
    expect(followupsAtRest[0].notesCipher).not.toContain(reviewBody.whatWasHard)

    const admin = expectOk(await request(teacher, episodePath + '/report?audience=ADMIN_STATUS'))
    expect(admin.report).toMatchObject({ audience: 'ADMIN_STATUS', delivery: {
      episodeStatus: 'FOLLOW_UP', band: 'K', materialForm: episode.form,
      assignments: expect.arrayContaining([{ role: 'TEACHER_CLASS', status: 'FINAL', coverage: expect.any(Array) }]),
    } })
    expect(JSON.stringify(admin)).not.toMatch(/factsHash|rawResponses|answer_key|typedValues|还未安排时间/)
    expect(await request(parent, episodePath + '/report?audience=ADMIN_STATUS')).toMatchObject({ code: 404 })

    const exportPath = episodePath + '/export'
    const exportInput = { profile: 'STATUS_ONLY', sourceScope: ['TEACHER_CLASS', 'STUDENT'] }
    const exportHeaders = { 'If-Match': String(admin.report.revision), 'Idempotency-Key': randomUUID() }
    expect(await request(teacher, exportPath, exportInput, 'POST', exportHeaders)).toMatchObject({ code: 403 })
    const exportGrant = await prisma.organizationCapabilityGrant.create({ data: {
      id: randomUUID(), organizationId: schoolId, membershipId, capability: 'REPORT_EXPORT', grantedByUserId: teacher.id,
    } })
    expect(await request(teacher, exportPath, { profile: 'AUTHORIZED_RAW', sourceScope: [started.attemptId + ':1'] }, 'POST', exportHeaders))
      .toMatchObject({ code: 403, json: { code: 'MATH_SUPPORT_EXPORT_RESEARCH_AUTHORIZATION_REQUIRED' } })
    const job = expectOk(await request(teacher, exportPath, exportInput, 'POST', exportHeaders), 202)
    const replay = expectOk(await request(teacher, exportPath, { ...exportInput, sourceScope: ['STUDENT', 'TEACHER_CLASS'] }, 'POST', exportHeaders), 202)
    expect(replay).toEqual(job)
    const jobPath = exportPath + '/jobs/' + job.jobId
    expect(expectOk(await request(teacher, jobPath))).toMatchObject({ status: 'PROCESSING' })
    expect(await request(outsider, jobPath)).toMatchObject({ code: 404 })
    const { runExportBatch } = await import('../../workers/exportBatchTask')
    expect(await runExportBatch({ id: 'synthetic-' + randomUUID(), data: { batchId: job.jobId }, opts: { attempts: 1 } }))
      .toMatchObject({ status: 'READY' })
    const artifact = await prisma.exportArtifact.findFirstOrThrow({ where: { batchId: job.jobId } })
    try {
      const { download } = expectOk(await request(teacher, jobPath))
      const downloadPath = download.path.slice(schoolPath.length)
      expect(await request(teacher, downloadPath)).toMatchObject({ code: 404 })
      const tokenHeader = { 'X-Export-Download-Token': download.token }
      expect(await request(parent, downloadPath, undefined, 'GET', tokenHeader)).toMatchObject({ code: 404 })
      const file = await schoolFetch(teacher, downloadPath, undefined, 'GET', tokenHeader)
      expect(file.status).toBe(200)
      expect(file.headers.get('cache-control')).toBe('private, no-store')
      const zip = await JSZip.loadAsync(await file.arrayBuffer())
      expect(Object.keys(zip.files).sort()).toEqual([
        'README.txt', 'actions.csv', 'codebook.json', 'episodes.csv', 'manifest.json', 'scores.csv', 'source_index.csv',
      ].sort())
      const scoresBytes = await zip.file('scores.csv')!.async('nodebuffer')
      expect(scoresBytes.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]))
      expect(scoresBytes.toString('utf8').trim().split('\r\n')).toHaveLength(1)
      const sourceIndex = await zip.file('source_index.csv')!.async('string')
      expect(sourceIndex).toContain('"TEACHER_CLASS","FINAL"')
      expect(sourceIndex).not.toMatch(/PARENT|TEACHER_OBSERVER|rawResponses|answer_key/)
      const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'))
      for (const entry of manifest.files) {
        const bytes = await zip.file(entry.name)!.async('nodebuffer')
        expect(bytes.length).toBe(entry.bytes)
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(entry.sha256)
      }
      const researcherId = randomUUID(), projectId = randomUUID(), grantId = randomUUID()
      await prisma.user.create({ data: { id: researcherId, username: name(researcherId), role: 'TEACHER',
        accountDomain: 'SURVEY', isActive: true, passwordHash: 'synthetic' } })
      const researcherLogin = 'math-' + researcherId.slice(0, 20)
      await prisma.surveyAccount.create({ data: { userId: researcherId, loginName: researcherLogin, normalizedLogin: researcherLogin } })
      await prisma.surveyResearcherGrant.create({ data: { userId: researcherId, status: 'ACTIVE', grantedBy: teacher.id } })
      await prisma.surveyMfaCredential.create({ data: { userId: researcherId, enabled: true, secretCipher: 'synthetic-only' } })
      await prisma.surveyProject.create({ data: { id: projectId, ownerUserId: researcherId, title: '合成数学研究项目',
        status: 'ACTIVE', collectionMode: 'SINGLE_UNLINKED', firstPublishedAt: new Date() } })
      const researchCore = template.units.find((unit: any) => unit.unitType === 'COGNITIVE')
      const researchSource = { attemptId: started.attemptId, epoch: 1, slotKey: researchCore.slotKey,
        definitionHash: researchCore.definitionHash, factsHash: finals[0].factsHash }
      const sourceScope = [started.attemptId + ':1:' + researchCore.slotKey]
      vi.stubEnv('DATA_PSEUDONYM_KEY', 'ab'.repeat(32))
      vi.stubEnv('MATH_SUPPORT_RESEARCH_EXPORT_GRANTS', JSON.stringify([{
        grantId, schoolId, episodeId: episode.id, holderId: teacher.id, surveyProjectId: projectId, projectOwnerId: researcherId,
        approvalReference: 'SYNTHETIC_RESEARCH_APPROVAL', profile: 'AUTHORIZED_RAW',
        sources: [researchSource], expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      }]))
      const consentPath = episodePath + '/research-consent'
      expect(await request(outsider, consentPath)).toMatchObject({ code: 404 })
      expect(await request(teacher, consentPath)).toMatchObject({ code: 404 })
      const researchRequest = (profile: string, scope = sourceScope) => request(teacher, exportPath,
        { profile, projectId, grantId, sourceScope: scope }, 'POST', { ...exportHeaders, 'Idempotency-Key': randomUUID() })
      const changeResearch = async (actor: typeof pupil, profile: string, allowed: boolean) => {
        const options = expectOk(await request(actor, consentPath)).options
        const option = options.find((value: any) => value.profile === profile)
        expect(option).toMatchObject({ projectTitle: '合成数学研究项目', sourceScope: sourceScope[0],
          permission: actor === pupil ? 'RESPONDENT' : 'GUARDIAN' })
        const { disclosureHash, permission } = option
        return request(actor, consentPath, { grantId, sourceScope: sourceScope[0], profile, permission, disclosureHash, allowed },
          'POST', { 'Idempotency-Key': randomUUID() })
      }
      for (const profile of ['AUTHORIZED_SCORES', 'AUTHORIZED_RAW']) {
        const optionPath = episodePath + '/research-export-options'
        expect(await researchRequest(profile)).toMatchObject({ code: 403 })
        expect(expectOk(await request(teacher, optionPath)).options.some((option: any) => option.profile === profile)).toBe(false)
        expectOk(await changeResearch(pupil, profile, true))
        expect(await researchRequest(profile)).toMatchObject({ code: 403 })
        expectOk(await changeResearch(parent, profile, true))
        expect(expectOk(await request(teacher, optionPath)).options).toEqual(expect.arrayContaining([
          expect.objectContaining({ profile, projectId, grantId, sources: [{ scope: sourceScope[0], title: researchCore.title }] }),
        ]))
        expect(await researchRequest(profile, [started.attemptId + ':1:unapproved-slot'])).toMatchObject({ code: 403 })
        const researchJob = expectOk(await researchRequest(profile), 202)
        expect(await runExportBatch({ id: 'synthetic-' + randomUUID(), data: { batchId: researchJob.jobId }, opts: { attempts: 1 } }))
          .toMatchObject({ status: 'READY' })
        const fileRow = await prisma.exportArtifact.findFirstOrThrow({ where: { batchId: researchJob.jobId } })
        try {
          const { download: attachment } = expectOk(await request(teacher, exportPath + '/jobs/' + researchJob.jobId))
          const researchFilePath = attachment.path.slice(schoolPath.length)
          const researchToken = { 'X-Export-Download-Token': attachment.token }
          const result = await schoolFetch(teacher, researchFilePath, undefined, 'GET', researchToken)
          expect(result.status).toBe(200)
          const researchZip = await JSZip.loadAsync(await result.arrayBuffer())
          const score = await researchZip.file('scores.csv')!.async('string')
          expect(score).toContain('"accuracy","1","ratio","8","8","complete"')
          expect(score).not.toContain(pupil.id)
          expect(score).not.toContain(started.attemptId)
          const sources = await researchZip.file('source_index.csv')!.async('string')
          expect(sources).toContain(researchSource.definitionHash)
          expect(sources).toContain(researchSource.factsHash)
          if (profile === 'AUTHORIZED_RAW') {
            const eventLines = (await researchZip.file('task_events.ndjson')!.async('string')).trim().split('\n')
            expect(eventLines).toHaveLength(8)
            expect(JSON.parse(eventLines[0])).toMatchObject({ slot_key: researchCore.slotKey, data: { choice: expect.any(String) } })
            expect(eventLines.join('')).not.toMatch(/answer_key|randomSeed|phaseStartedAt|bindingHash/)
            expect(researchZip.file('responses.csv')).not.toBeNull()
          } else {
            expect(researchZip.file('responses.csv')).toBeNull()
            expect(researchZip.file('task_events.ndjson')).toBeNull()
          }
          expect(await request(outsider, researchFilePath, undefined, 'GET', researchToken)).toMatchObject({ code: 404 })
          expectOk(await changeResearch(parent, profile, false))
          expect((await schoolFetch(teacher, researchFilePath, undefined, 'GET', researchToken)).status).toBe(404)
        } finally {
          await unlink(validateStorageKey(fileRow.storageKey))
        }
      }
      await prisma.organizationCapabilityGrant.update({ where: { id: exportGrant.id },
        data: { revokedAt: new Date(), revokedByUserId: teacher.id } })
      expect(await request(teacher, downloadPath, undefined, 'GET', tokenHeader)).toMatchObject({ code: 404 })
    } finally {
      await unlink(validateStorageKey(artifact.storageKey))
    }

    const sharePath = episodePath + '/class-sharing'
    const allowClassSharing = async (actor: typeof pupil, allowed: boolean) => {
      const sharing = expectOk(await request(actor, sharePath))
      return request(actor, sharePath, { disclosureHash: sharing.disclosureHash, allowed })
    }
    const currentEpisode = await prisma.mathSupportEpisode.findUniqueOrThrow({ where: { id: episode.id } })
    expect(await request(teacher, sharePath)).toMatchObject({ code: 404 })
    expectOk(await allowClassSharing(pupil, true))
    expect(await hasMathSupportClassSharing(prisma, currentEpisode)).toBe(false)
    expectOk(await allowClassSharing(parent, true))
    expect(await hasMathSupportClassSharing(prisma, currentEpisode)).toBe(true)
    expect((await request(secondParent, sharePath)).code).toBe(409)
    const classOptionsPath = '/classes/' + classId + '/report-options?band=K'
    expect(await request(pupil, classOptionsPath)).toMatchObject({ code: 404 })
    const { options } = expectOk(await request(teacher, classOptionsPath))
    const selectedOption = options.find((option: any) => option.form === episode.form && option.neutralReadAloud
      && option.inputMode === 'SELF' && option.label === '数与关系')
    expect(selectedOption).toBeTruthy()
    const schoolDate = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10)
    const query = new URLSearchParams({ band: 'K', toolIdentity: selectedOption.toolIdentity, dateWindow: schoolDate + '/' + schoolDate })
    const groupPath = '/classes/' + classId + '/report?' + query
    const aggregate = expectOk(await request(teacher, groupPath))
    expect(aggregate).toMatchObject({ status: 'SUPPRESSED', className: '合成学前班', band: 'K' })
    expect(aggregate).not.toHaveProperty('metrics')
    expect(aggregate).not.toHaveProperty('releaseHash')
    expect(await prisma.mathSupportClassPublication.count({ where: { schoolId, classId } })).toBe(0)
    async function addClassContributor() {
      const member = { id: randomUUID(), role: UserRole.STUDENT }
      await prisma.user.create({ data: {
        id: member.id, username: name(member.id), role: member.role, passwordHash: 'synthetic',
        accountDomain: 'SCHOOL', mustChangePassword: false, tokenVersion: 0,
      } })
      const eligible = await prisma.campusStudentEligibility.create({ data: {
        id: randomUUID(), organizationId: schoolId, classUnitId: classId, studentNoDigest: randomUUID(), rosterVersion: 1, claimedUserId: member.id,
      } })
      await prisma.campusStudentEnrollment.create({ data: {
        userId: member.id, organizationId: schoolId, classUnitId: classId, status: 'APPROVED', rosterVersion: 1, eligibilityId: eligible.id,
      } })
      await prisma.parentStudentRelationship.create({ data: { id: randomUUID(), parentUserId: parent.id, studentUserId: member.id,
        status: 'ACTIVE', approvedAt: new Date(), approvedByUserId: teacher.id } })
      const memberEpisode = await prisma.mathSupportEpisode.create({ data: {
        id: randomUUID(), schoolId, subjectStudentId: member.id, classId, periodId, retentionPolicyId,
        responsibleActorId: teacher.id, gradeLabel: currentEpisode.gradeLabel, band: 'K', form: currentEpisode.form,
        formAlgorithm: currentEpisode.formAlgorithm, purpose: 'COMPREHENSIVE', kitVersion: currentEpisode.kitVersion,
      } })
      const memberPath = '/episodes/' + memberEpisode.id
      const memberSelection = selectionFor(profile)
      const required = getMathSupportExposure(profile.studentSegments[0][0])!.confirmationKey
      const memberPlan = expectOk(await request(teacher, memberPath + '/compile', {
        ...memberSelection, knowledgeStates: { [required]: 'TAUGHT' },
      }, 'POST', { 'If-Match': '1' }))
      const { assignmentIds: [memberId] } = expectOk(await request(teacher, memberPath + '/assign',
        { snapshotHash: memberPlan.snapshotHash }, 'POST', { 'If-Match': '2' }))
      const memberRolePath = '/roles/' + memberId
      const memberGuardian = expectOk(await request(parent, memberPath + '/guardian-notice'))
      expectOk(await request(parent, memberPath + '/guardian-consent', { disclosureHash: memberGuardian.disclosureHash, accepted: true }))
      const memberRole = expectOk(await request(member, memberRolePath))
      expectOk(await request(member, memberRolePath + '/consent', { disclosureHash: memberRole.notice.disclosureHash, accepted: true }))
      const memberAttempt = expectOk(await request(member, memberRolePath + '/start', {}))
      const memberRuntime = '/composite-attempts/' + memberAttempt.attemptId + '/v2'
      const memberPage = expectOk(await request(member, memberRuntime + '/whole'))
      const memberTemplate = expectOk(await request(member, memberRuntime + '/whole/template/' + memberPage.templateHash))
      await completeCoreUnits(member, memberRuntime, memberTemplate.units)
      expectOk(await request(member, memberRuntime + '/whole/submit', { attemptEpoch: memberAttempt.attemptEpoch,
        submissionId: randomUUID(), publicationHash: memberPage.publicationHash, slotSetHash: memberPage.slotSetHash, units: {},
      }))
      for (const actor of [member, parent]) {
        const sharing = expectOk(await request(actor, memberPath + '/class-sharing'))
        expectOk(await request(actor, memberPath + '/class-sharing', { disclosureHash: sharing.disclosureHash, allowed: true }))
      }
    }
    for (let batch = 0; batch < 3; batch++) await Promise.all(Array.from({ length: 3 }, () => addClassContributor()))
    const released = expectOk(await request(teacher, groupPath))
    expect(released).toMatchObject({ status: 'READY', metrics: expect.arrayContaining([
      expect.objectContaining({ id: 'accuracy', state: 'READY', mean: 1, validNRange: [10, 14] }),
      expect.objectContaining({ id: 'facet:quantity', label: '数量', state: 'READY', mean: 1, validNRange: [10, 14] }),
      expect.objectContaining({ id: 'facet:relation', label: '数量关系', state: 'READY', mean: 1, validNRange: [10, 14] }),
    ]) })
    expect(JSON.stringify(released)).not.toMatch(/"(studentId|sourceResultHash|facet|answer_key)"/)
    expect(await prisma.mathSupportClassPublication.count({ where: { schoolId, classId } })).toBe(1)
    await addClassContributor()
    expect(expectOk(await request(teacher, groupPath))).toMatchObject({ status: 'SUPPRESSED' })
    expectOk(await allowClassSharing(parent, false))
    expect(await hasMathSupportClassSharing(prisma, currentEpisode)).toBe(false)
    expect(expectOk(await request(teacher, groupPath))).toMatchObject({ status: 'SUPPRESSED' })
    expect(expectOk(await request(pupil, reportPath))).toEqual(ready)

    await prisma.parentStudentRelationship.update({ where: { id: relationshipId }, data: { status: 'REVOKED', revokedAt: new Date() } })
    expect(await request(pupil, reportPath)).toMatchObject({ code: 404 })
    expect(expectOk(await request(teacher, classroomReportPath))).toEqual(classroomReport)
    await prisma.$executeRaw`
      UPDATE organization_staff_class_assignments SET valid_until = statement_timestamp()
      WHERE organization_id = ${schoolId} AND membership_id = ${membershipId} AND class_unit_id = ${classId}
    `
    expect(await request(teacher, classroomReportPath)).toMatchObject({ code: 404 })
    expect(await request(teacher, classroomRuntime + '/whole')).toMatchObject({ code: 404 })
    expect(await request(teacher, groupPath)).toMatchObject({ code: 404 })
  }, 120_000)

  it('carries a P1 refusal into the native FINAL without counting it as a zero or a valid response', async () => {
    const primary = { id: randomUUID(), role: UserRole.STUDENT }
    const grade = randomUUID(), room = randomUUID()
    await prisma.user.create({ data: { id: primary.id, username: name(primary.id), role: primary.role,
      accountDomain: 'SCHOOL', passwordHash: 'synthetic', mustChangePassword: false, tokenVersion: 0 } })
    await prisma.$executeRaw`
      INSERT INTO organization_units (id, organization_id, unit_kind, name, parent_unit_id)
      VALUES (${grade}, ${schoolId}, 'GRADE', '小学一年级', NULL), (${room}, ${schoolId}, 'CLASS', '合成一年级', ${grade})
    `
    await prisma.$executeRaw`
      INSERT INTO organization_staff_class_assignments (id, organization_id, membership_id, class_unit_id, staff_role)
      VALUES (${randomUUID()}, ${schoolId}, ${membershipId}, ${room}, 'HOMEROOM')
    `
    await prisma.campusClassAdmission.create({ data: { organizationId: schoolId, classUnitId: room, status: 'APPROVED' } })
    const eligibility = await prisma.campusStudentEligibility.create({ data: {
      id: randomUUID(), organizationId: schoolId, classUnitId: room, studentNoDigest: randomUUID(), rosterVersion: 1, claimedUserId: primary.id,
    } })
    await prisma.campusStudentEnrollment.create({ data: {
      userId: primary.id, organizationId: schoolId, classUnitId: room, status: 'APPROVED', rosterVersion: 1, eligibilityId: eligibility.id,
    } })
    await prisma.parentStudentRelationship.create({ data: {
      id: randomUUID(), parentUserId: parent.id, studentUserId: primary.id, status: 'ACTIVE', approvedAt: new Date(), approvedByUserId: teacher.id,
    } })
    vi.stubEnv('MATH_SUPPORT_SCHOOL_PILOT_GRANTS', JSON.stringify([{
      schoolId, manifestHash: mathSupportManifestHash, bands: ['P1'], expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    }]))
    const episode = expectOk(await request(teacher, '/episodes', {
      subjectStudentId: primary.id, classId: room, periodId, band: 'P1', purpose: 'COMPREHENSIVE',
      responsibleActorId: teacher.id, retentionPolicyId,
    }), 201)
    const episodePath = '/episodes/' + episode.id
    const profile = listMathSupportProfiles().find(row => row.band === 'P1' && row.form === episode.form)!
    const taskId = profile.optionalStudentTools.find(id => id.endsWith('_reengage'))!
    const exposure = getMathSupportExposure(taskId)!.confirmationKey
    const frozen = expectOk(await request(teacher, episodePath + '/compile', {
      protocolKey: profile.protocolKey, form: profile.form, knowledgeStates: { [exposure]: 'TAUGHT' },
      optionalStudentTools: [taskId],
      accommodations: { neutralReadAloud: false, inputMode: 'SELF' },
    }, 'POST', { 'If-Match': '1' }))
    const { assignmentIds: [assignmentId] } = expectOk(await request(teacher, episodePath + '/assign',
      { snapshotHash: frozen.snapshotHash }, 'POST', { 'If-Match': '2' }))
    const rolePath = '/roles/' + assignmentId
    const guardian = expectOk(await request(parent, episodePath + '/guardian-notice'))
    expectOk(await request(parent, episodePath + '/guardian-consent', { disclosureHash: guardian.disclosureHash, accepted: true }))
    const role = expectOk(await request(primary, rolePath))
    expectOk(await request(primary, rolePath + '/consent', { disclosureHash: role.notice.disclosureHash, accepted: true }))
    const started = expectOk(await request(primary, rolePath + '/start', {}))
    const runtime = '/composite-attempts/' + started.attemptId + '/v2'
    const page = expectOk(await request(primary, runtime + '/whole'))
    const template = expectOk(await request(primary, runtime + '/whole/template/' + page.templateHash))
    const behavior = template.units.find((row: any) => row.slotKey === taskId)
    expect(behavior).toMatchObject({ unitType: 'COGNITIVE', testType: 'ml_math_reengage' })
    const material = loadMathLearningBank().get(taskId)!
    if (material.test_type !== 'ml_math_reengage') throw new Error('Wrong test material')
    let revision = 0
    const step = async (command?: object) => {
      const response = expectOk(await request(primary, runtime + '/learning/' + taskId, { attemptEpoch: 1, expectedRevision: revision,
        action: command ? { type: 'commit', command } : { type: 'start' } }))
      revision = response.revision
      return response
    }
    const phasePath = runtime + '/learning/' + taskId
    const phaseKey = { 'Idempotency-Key': randomUUID() }
    const startCommand = { attemptEpoch: 1, expectedRevision: 0, action: { type: 'start' } }
    const firstStep = expectOk(await request(primary, phasePath, startCommand, 'POST', phaseKey))
    expect(expectOk(await request(primary, phasePath, startCommand, 'POST', phaseKey))).toEqual(firstStep)
    expect(await request(primary, phasePath, { ...startCommand, action: { type: 'refresh' } }, 'POST', phaseKey))
      .toMatchObject({ code: 409, json: { code: 'IDEMPOTENCY_CONFLICT' } })
    revision = firstStep.revision
    await step({ kind: 'practice' })
    for (const item of material.practice) {
      await step({ kind: 'answer', itemId: item.item_id, optionKey: item.answer_key })
      await step({ kind: 'next' })
    }
    const first = await step({ kind: 'beginFormal' })
    expect(JSON.stringify(first.view)).not.toMatch(/answer_key|rationale/)
    const item = material.items[0]
    const wrong = item.options.find(option => option.key !== item.answer_key)!
    expect((await step({ kind: 'answer', itemId: item.item_id, optionKey: wrong.key })).view)
      .toMatchObject({ phase: 'mathReengageDecision', itemId: item.item_id })
    expect((await step({ kind: 'choose', itemId: item.item_id, selection: 'hint_retry' })).view)
      .toMatchObject({ phase: 'mathReengageItem', retry: true, hint: item.hint })
    await step({ kind: 'answer', itemId: item.item_id, optionKey: item.answer_key })
    expect((await step({ kind: 'stop' })).status).toBe('LOCKED')
    const key = 'math_student_experience_p1_zh_cn'
    const slot = template.units.find((row: any) => row.slotKey === key)
    const draft = getMathSupportScaleDraft(key, 'P1')
    const items = draft.dimensions[0].items
    const refused = mathSupportMissingResponseValue('prefer_not_answer')
    const publicItem = slot.definition.items.find((row: any) => row.itemCode === items[2])
    expect(publicItem.options).toContainEqual({ value: refused, label: '暂时不想回答' })
    const submit = { attemptEpoch: started.attemptEpoch, submissionId: randomUUID(), publicationHash: page.publicationHash,
      slotSetHash: page.slotSetHash, units: { [key]: { unitType: 'SCALE', definitionHash: slot.definitionHash, answers: [
        { itemCode: items[0], responseValue: '0' }, { itemCode: items[1], responseValue: 2 }, { itemCode: items[2], responseValue: refused },
      ] } } }
    expectOk(await request(primary, runtime + '/whole/submit', submit))
    const final = await prisma.compositeAttemptFinal.findUniqueOrThrow({ where: { attemptId_attemptEpoch: {
      attemptId: started.attemptId, attemptEpoch: started.attemptEpoch,
    } } })
    expect(decodeCompositeFinalRaw(final.rawCipher, final.rawHash).units[key]).toMatchObject({ values: ['0', 2, refused] })
    expect(decodeCompositeFinalFacts(final.factsCipher, final.factsHash).units[key]).toMatchObject({ quality: { status: 'limited' } })
    const taskFact = decodeCompositeFinalFacts(final.factsCipher, final.factsHash).units[taskId]
    expect(taskFact).toMatchObject({ unitType: 'COGNITIVE', metrics: {
      errorOpportunities: 1, reengaged: 1, hintChosen: 1, retryCorrect: 1, retryAccuracy: null, reengageRate: null,
    } })
    const report = expectOk(await request(primary, episodePath + '/report?audience=STUDENT')).report
    expect(report.cards.find((card: any) => card.text.includes('真实错误机会'))).toMatchObject({
      metric: { value: null, validN: 1, plannedN: 6 },
    })
    expect(report.cards.find((card: any) => card.type === 'self' && card.text.startsWith('数学兴趣'))).toMatchObject({
      metric: { value: null, validN: 2, plannedN: 3, quality: 'unavailable' },
    })

    const challengeEpisode = expectOk(await request(teacher, '/episodes', {
      subjectStudentId: primary.id, classId: room, periodId, band: 'P1', purpose: 'TARGETED',
      responsibleActorId: teacher.id, retentionPolicyId,
    }), 201)
    const challengePath = '/episodes/' + challengeEpisode.id
    const challengeProfile = listMathSupportProfiles().find(row => row.band === 'P1' && row.form === challengeEpisode.form)!
    const challengeKey = challengeProfile.optionalStudentTools.find(id => id.endsWith('_challenge'))!
    const challengeSource = loadMathLearningBank().get(challengeKey)!
    if (challengeSource.test_type !== 'ml_math_challenge') throw new Error('Wrong challenge material')
    const challengeFrozen = expectOk(await request(teacher, challengePath + '/compile', {
      protocolKey: challengeProfile.protocolKey, form: challengeProfile.form,
      knowledgeStates: { [getMathSupportExposure(challengeKey)!.confirmationKey]: 'TAUGHT' }, optionalStudentTools: [challengeKey],
      accommodations: { neutralReadAloud: true, inputMode: 'POINT_AND_RECORDER' },
    }, 'POST', { 'If-Match': '1' }))
    const { assignmentIds: [challengeRoleId] } = expectOk(await request(teacher, challengePath + '/assign',
      { snapshotHash: challengeFrozen.snapshotHash }, 'POST', { 'If-Match': '2' }))
    const challengeNotice = expectOk(await request(parent, challengePath + '/guardian-notice'))
    expectOk(await request(parent, challengePath + '/guardian-consent', { disclosureHash: challengeNotice.disclosureHash, accepted: true }))
    const challengeRolePath = '/roles/' + challengeRoleId
    const challengeRole = expectOk(await request(primary, challengeRolePath))
    expectOk(await request(primary, challengeRolePath + '/consent', { disclosureHash: challengeRole.notice.disclosureHash, accepted: true }))
    const challengeAttempt = expectOk(await request(primary, challengeRolePath + '/start', {}))
    const challengeRuntime = '/composite-attempts/' + challengeAttempt.attemptId + '/v2'
    const challengePage = expectOk(await request(primary, challengeRuntime + '/whole'))
    let challengeRevision = 0
    const challengeStep = async (command?: object) => {
      const result = expectOk(await request(primary, challengeRuntime + '/learning/' + challengeKey, {
        attemptEpoch: 1, expectedRevision: challengeRevision,
        action: command ? { type: 'commit', command } : { type: 'start' },
      }))
      challengeRevision = result.revision
      return result
    }
    await challengeStep()
    await challengeStep({ kind: 'practice' })
    for (const item of challengeSource.practice) {
      await challengeStep({ kind: 'answer', itemId: item.item_id, optionKey: item.answer_key })
      await challengeStep({ kind: 'next' })
    }
    await challengeStep({ kind: 'beginFormal' })
    for (const [i, item] of challengeSource.calibration.entries()) {
      const choice = i >= 5 && i <= 7 ? item.options.find(option => option.key !== item.answer_key)!.key : item.answer_key
      await challengeStep({ kind: 'answer', itemId: item.item_id, optionKey: choice })
    }
    let offer = await challengeStep({ kind: 'next' })
    for (const [i, round] of challengeSource.rounds.slice(0, 8).entries()) {
      expect(JSON.stringify(offer.view)).not.toMatch(/"(answer_key|itemId|prompt)"/)
      const side = i < 6 ? round.higher_side : round.higher_side === 'left' ? 'right' : 'left'
      const formal = await challengeStep({ kind: 'chooseOffer', round: round.round, side })
      const item = challengeSource.execution_pool[i < 6 ? 2 : 1][round.execution_item_index]
      expect(formal.view.item.itemId).toBe(item.item_id)
      const feedback = await challengeStep({ kind: 'answer', itemId: item.item_id, optionKey: item.answer_key })
      expect(feedback.view.feedback).toMatchObject({ correct: true, points: i < 6 ? round.higher_reward : 1 })
      if (i < 7) offer = await challengeStep({ kind: 'next' })
    }
    expect((await challengeStep({ kind: 'stop' })).status).toBe('LOCKED')
    expectOk(await request(primary, challengeRuntime + '/whole/submit', { attemptEpoch: 1, submissionId: randomUUID(),
      publicationHash: challengePage.publicationHash, slotSetHash: challengePage.slotSetHash, units: {},
    }))
    const challengeReport = expectOk(await request(primary, challengePath + '/report?audience=STUDENT')).report
    expect(challengeReport.cards.find((card: any) => card.text.includes('负荷较高'))).toMatchObject({
      metric: { value: 0.75, validN: 8, plannedN: 12 },
    })

    const monitorEpisode = expectOk(await request(teacher, '/episodes', {
      subjectStudentId: primary.id, classId: room, periodId, band: 'P1', purpose: 'TARGETED',
      responsibleActorId: teacher.id, retentionPolicyId,
    }), 201)
    const monitorPath = '/episodes/' + monitorEpisode.id
    const monitorProfile = listMathSupportProfiles().find(row => row.band === 'P1' && row.form === monitorEpisode.form)!
    const monitorKey = monitorProfile.optionalStudentTools.find(id => id.endsWith('_monitor'))!
    const monitorSource = loadMathLearningBank().get(monitorKey)!
    if (monitorSource.test_type !== 'ml_math_monitor') throw new Error('Wrong monitoring material')
    const monitorFrozen = expectOk(await request(teacher, monitorPath + '/compile', {
      protocolKey: monitorProfile.protocolKey, form: monitorProfile.form,
      knowledgeStates: { [getMathSupportExposure(monitorKey)!.confirmationKey]: 'TAUGHT' }, optionalStudentTools: [monitorKey],
      accommodations: { neutralReadAloud: true, inputMode: 'POINT_AND_RECORDER' },
    }, 'POST', { 'If-Match': '1' }))
    const { assignmentIds: [monitorRoleId] } = expectOk(await request(teacher, monitorPath + '/assign',
      { snapshotHash: monitorFrozen.snapshotHash }, 'POST', { 'If-Match': '2' }))
    const monitorNotice = expectOk(await request(parent, monitorPath + '/guardian-notice'))
    expectOk(await request(parent, monitorPath + '/guardian-consent', { disclosureHash: monitorNotice.disclosureHash, accepted: true }))
    const monitorRolePath = '/roles/' + monitorRoleId
    const monitorRole = expectOk(await request(primary, monitorRolePath))
    expectOk(await request(primary, monitorRolePath + '/consent', { disclosureHash: monitorRole.notice.disclosureHash, accepted: true }))
    const monitorAttempt = expectOk(await request(primary, monitorRolePath + '/start', {}))
    const monitorRuntime = '/composite-attempts/' + monitorAttempt.attemptId + '/v2'
    const monitorPage = expectOk(await request(primary, monitorRuntime + '/whole'))
    let monitorRevision = 0
    const monitorStep = async (action: object) => {
      const result = expectOk(await request(primary, monitorRuntime + '/learning/' + monitorKey,
        { attemptEpoch: 1, expectedRevision: monitorRevision, action }))
      monitorRevision = result.revision
      return result
    }
    const monitorCommit = (command: object) => monitorStep({ type: 'commit', command })
    await monitorStep({ type: 'start' })
    await monitorCommit({ kind: 'practice' })
    for (const item of monitorSource.practice) {
      await monitorCommit({ kind: 'answer', itemId: item.item_id, optionKey: item.answer_key })
      await monitorCommit({ kind: 'next' })
    }
    expect((await monitorCommit({ kind: 'beginStudy' })).view.phase).toBe('mathMonitorStudy')
    expect((await monitorCommit({ kind: 'interrupt' })).view).toMatchObject({ phase: 'mathMonitorRest', interrupted: true })
    await delay(10_020)
    const judgment = (await monitorStep({ type: 'refresh' })).view
    expect(judgment.phase).toBe('mathMonitorJudgment')
    expect(JSON.stringify(judgment)).not.toMatch(/"(answer_key|rule_text|input|choices)"/)
    const firstMonitor = monitorSource.test_items[0]
    expect((await monitorCommit({ kind: 'judge', itemId: firstMonitor.item_id, value: 75 })).view)
      .toMatchObject({ phase: 'mathMonitorAnswer', item: { itemId: firstMonitor.item_id } })
    await monitorCommit({ kind: 'answer', itemId: firstMonitor.item_id, optionKey: firstMonitor.answer_key })
    expect((await monitorCommit({ kind: 'stop' })).status).toBe('LOCKED')
    expectOk(await request(primary, monitorRuntime + '/whole/submit', {
      attemptEpoch: 1, submissionId: randomUUID(), publicationHash: monitorPage.publicationHash, slotSetHash: monitorPage.slotSetHash, units: {},
    }))
    const monitorReport = expectOk(await request(primary, monitorPath + '/report?audience=STUDENT')).report
    expect(monitorReport.cards).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: '新规则应用题有效作答 1 道，答对 1 道。', metric: { value: 1, quality: 'limited', unit: 'ratio', validN: 1, plannedN: 8 } }),
      expect.objectContaining({ text: '本次学习卡未完整呈现。第 1 题，答题前估计 75%，实际答对。' }),
    ]))

    const restudyEpisode = expectOk(await request(teacher, '/episodes', {
      subjectStudentId: primary.id, classId: room, periodId, band: 'P1', purpose: 'TARGETED',
      responsibleActorId: teacher.id, retentionPolicyId,
    }), 201)
    const restudyPath = '/episodes/' + restudyEpisode.id
    const restudyProfile = listMathSupportProfiles().find(row => row.band === 'P1' && row.form === restudyEpisode.form)!
    const restudyKey = restudyProfile.optionalStudentTools.find(id => id.endsWith('_restudy'))!
    const restudySource = loadMathLearningBank().get(restudyKey)!
    if (restudySource.test_type !== 'ml_math_restudy') throw new Error('Wrong restudying material')
    const restudyFrozen = expectOk(await request(teacher, restudyPath + '/compile', {
      protocolKey: restudyProfile.protocolKey, form: restudyProfile.form,
      knowledgeStates: { [getMathSupportExposure(restudyKey)!.confirmationKey]: 'TAUGHT' }, optionalStudentTools: [restudyKey],
      accommodations: { neutralReadAloud: true, inputMode: 'POINT_AND_RECORDER', administrationTimeZone: 'Asia/Tokyo' },
    }, 'POST', { 'If-Match': '1' }))
    const { assignmentIds: [restudyRoleId] } = expectOk(await request(teacher, restudyPath + '/assign',
      { snapshotHash: restudyFrozen.snapshotHash }, 'POST', { 'If-Match': '2' }))
    const restudyNotice = expectOk(await request(parent, restudyPath + '/guardian-notice'))
    expectOk(await request(parent, restudyPath + '/guardian-consent', { disclosureHash: restudyNotice.disclosureHash, accepted: true }))
    const restudyRolePath = '/roles/' + restudyRoleId
    const restudyRole = expectOk(await request(primary, restudyRolePath))
    expectOk(await request(primary, restudyRolePath + '/consent', { disclosureHash: restudyRole.notice.disclosureHash, accepted: true }))
    const restudyAttempt = expectOk(await request(primary, restudyRolePath + '/start', {}))
    const restudyRuntime = '/composite-attempts/' + restudyAttempt.attemptId + '/v2'
    const restudyPage = expectOk(await request(primary, restudyRuntime + '/whole'))
    let restudyRevision = 0
    const restudyUrl = restudyRuntime + '/learning/' + restudyKey
    async function restudyStep(action: object) {
      const result = expectOk(await request(primary, restudyUrl, { attemptEpoch: 1, expectedRevision: restudyRevision, action }))
      restudyRevision = result.revision
      return result
    }
    const restudyCommit = (command: object) => restudyStep({ type: 'commit', command })
    const [firstRound, secondRound] = restudySource.rounds
    await restudyStep({ type: 'start' })
    await restudyCommit({ kind: 'startPractice' })
    for (const item of restudySource.practice) {
      await restudyCommit({ kind: 'answer', itemId: item.item_id, optionKey: item.answer_key })
      await restudyCommit({ kind: 'nextPractice' })
    }
    const firstPre = firstRound.pretest[0]
    const reveal = { type: 'commit', command: { kind: 'viewFeedback', round: 1, itemId: firstPre.item_id } }
    expect((await restudyCommit({ kind: 'beginRound' })).view).toMatchObject({ phase: 'mathRestudyStudy', round: 1 })
    await restudyCommit({ kind: 'interrupt' })
    const secureStep = (action: object, revision = restudyRevision, key = randomUUID()) =>
      request(primary, restudyUrl, { attemptEpoch: 1, expectedRevision: revision, action }, 'POST', { 'Idempotency-Key': key })
    expect(await secureStep(reveal)).toMatchObject({ code: 409, json: { code: 'PRETEST_NOT_COMPLETE' } })
    let feedback
    for (const item of firstRound.pretest) feedback = (await restudyCommit({ kind: 'skip', itemId: item.item_id })).view
    expect(feedback).toMatchObject({ phase: 'mathRestudyFeedback', condition: firstRound.condition })
    expect(JSON.stringify(feedback)).not.toMatch(/"(correctText|answer_key|rationale)"/)
    const otherRound = { type: 'commit', command: { kind: 'viewFeedback', round: 2, itemId: secondRound.pretest[0].item_id } }
    expect(await secureStep(otherRound)).toMatchObject({ code: 404, json: { code: 'FEEDBACK_UNAVAILABLE' } })
    expect((await request(parent, restudyUrl, { attemptEpoch: 1, expectedRevision: restudyRevision, action: reveal })).code).toBe(404)
    const oldRevision = restudyRevision
    const revealKey = randomUUID()
    const itemReveal = expectOk(await secureStep(reveal, oldRevision, revealKey))
    expect(itemReveal.view).toMatchObject({ phase: 'mathRestudyFeedbackDetail', itemId: firstPre.item_id,
      status: 'SKIPPED', selectedText: null, correctText: firstPre.answer_text })
    expect(expectOk(await secureStep(reveal, oldRevision, revealKey))).toEqual(itemReveal)
    restudyRevision = itemReveal.revision
    const studyAction = { type: 'commit', command: { kind: 'startRestudy', round: 1,
      ...(firstRound.condition === 'self' ? { indices: [0, 1, 2, 3] } : {}),
    } }
    const studyRevision = restudyRevision
    const studyKey = randomUUID()
    const locked = expectOk(await secureStep(studyAction, studyRevision, studyKey))
    restudyRevision = locked.revision
    expect(locked.view).toMatchObject({ phase: 'mathRestudyStudy', round: 1, initial: false, count: 4 })
    expect(await secureStep(reveal, oldRevision, revealKey)).toMatchObject({ code: 409, json: { code: 'FEEDBACK_CLOSED' } })
    expect(await secureStep(reveal)).toMatchObject({ code: 409, json: { code: 'FEEDBACK_CLOSED' } })
    const checkpoint = expectOk(await request(primary, restudyRuntime + '/checkpoint'))
    expect(checkpoint.envelope.drafts[restudyKey]).toBeUndefined()
    await restudyCommit({ kind: 'interrupt' })
    expect(await secureStep(studyAction, studyRevision, studyKey)).toMatchObject({ code: 409, json: { code: 'RESTART_REQUIRED' } })
    for (const item of firstRound.posttest) {
      await restudyCommit({ kind: 'answer', itemId: item.item_id, optionKey: item.answer_key })
    }
    expect((await restudyStep({ type: 'start' })).view).toEqual({ phase: 'mathRestudyControl', step: 'round_break' })
    expect((await restudyCommit({ kind: 'stop' })).status).toBe('LOCKED')
    expectOk(await request(primary, restudyRuntime + '/whole/submit', {
      attemptEpoch: 1, submissionId: randomUUID(), publicationHash: restudyPage.publicationHash, slotSetHash: restudyPage.slotSetHash, units: {},
    }))
    const restudyReport = expectOk(await request(primary, restudyPath + '/report?audience=STUDENT')).report
    expect(restudyReport.cards).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: expect.stringContaining('后测有效 12 题，答对 12 题。正确率 100.0%。') }),
      expect.objectContaining({ text: expect.stringContaining('本轮未达到报告配对变化的条件。') }),
    ]))

    const restudyCurrent = expectOk(await request(teacher, restudyPath))
    const closingKey = randomUUID()
    const closeEpisode = () => request(teacher, restudyPath + '/close', {}, 'POST',
      { 'If-Match': String(restudyCurrent.revision), 'Idempotency-Key': closingKey })
    const closed = expectOk(await closeEpisode())
    expect(closed).toMatchObject({ status: 'CLOSED', revision: restudyCurrent.revision + 1 })
    expect(expectOk(await closeEpisode())).toEqual(closed)
    const history = expectOk(await request(primary, restudyPath + '/report?audience=STUDENT')).report
    expect(history).toEqual(restudyReport)
    expect((await request(primary, restudyRolePath + '/start', {})).code).toBe(404)
    expect(expectOk(await request(primary, restudyPath + '/actions'))).toMatchObject({ canWrite: false })

    const unstartedEpisode = expectOk(await request(teacher, '/episodes', {
      subjectStudentId: primary.id, classId: room, periodId, band: 'P1', purpose: 'TARGETED',
      responsibleActorId: teacher.id, retentionPolicyId,
    }), 201)
    const unstartedPath = '/episodes/' + unstartedEpisode.id
    const unstartedProfile = listMathSupportProfiles().find(row => row.band === 'P1' && row.form === unstartedEpisode.form)!
    const unstartedFrozen = expectOk(await request(teacher, unstartedPath + '/compile', {
      protocolKey: unstartedProfile.protocolKey, form: unstartedProfile.form,
      knowledgeStates: {}, accommodations: { neutralReadAloud: false, inputMode: 'SELF' },
    }, 'POST', { 'If-Match': '1' }))
    const unstarted = expectOk(await request(teacher, unstartedPath + '/assign',
      { snapshotHash: unstartedFrozen.snapshotHash, permittedRespondents: { parentIds: [parent.id] } }, 'POST', { 'If-Match': '2' }))
    const reason = { reasonCode: 'SCHEDULE_CHANGED' }
    expect((await request(parent, unstartedPath + '/cancel', reason, 'POST', { 'If-Match': '3' })).code).toBe(404)
    expect(await request(teacher, unstartedPath + '/cancel', reason, 'POST', { 'If-Match': '2' }))
      .toMatchObject({ code: 409, json: { code: 'MATH_SUPPORT_REVISION_CONFLICT' } })
    const cancelled = expectOk(await request(teacher, unstartedPath + '/cancel', reason, 'POST', { 'If-Match': '3' }))
    expect(cancelled).toMatchObject({ status: 'CANCELLED', revision: 4 })
    expect((await request(primary, '/roles/' + unstarted.assignmentIds[0] + '/start', {})).code).toBe(404)
    expect((await request(parent, '/roles/' + unstarted.assignmentIds[1])).code).toBe(404)
    const cancelledReport = expectOk(await request(teacher, unstartedPath + '/report?audience=ADMIN_STATUS')).report
    expect(cancelledReport.delivery.assignments).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: 'STUDENT', status: 'REVOKED' }), expect.objectContaining({ role: 'PARENT', status: 'REVOKED' }),
    ]))

    const earlier = { subjectStudentId: primary.id, classId: room, periodId, band: 'P1', purpose: 'TARGETED',
      responsibleActorId: teacher.id, retentionPolicyId, previousAttemptId: restudyAttempt.attemptId }
    expect(await request(teacher, '/episodes', { ...earlier, retestUse: 'MEASUREMENT' }))
      .toMatchObject({ code: 422, json: { code: 'MATH_SUPPORT_RETEST_INTERVAL_INSUFFICIENT' } })
    expect(await request(teacher, '/episodes', { ...earlier, previousAttemptId: randomUUID(), retestUse: 'PRACTICE' }))
      .toMatchObject({ code: 404, json: { code: 'MATH_SUPPORT_RETEST_UNAVAILABLE' } })
    const practice = expectOk(await request(teacher, '/episodes', { ...earlier, retestUse: 'PRACTICE' }), 201)
    expect(practice).toMatchObject({ retestUse: 'PRACTICE', previousAttemptId: earlier.previousAttemptId,
      form: restudyEpisode.form === 'A' ? 'B' : 'A' })
    const practicePath = '/episodes/' + practice.id
    const practiceProfile = listMathSupportProfiles().find(row => row.band === 'P1' && row.form === practice.form)!
    const practiceFrozen = expectOk(await request(teacher, practicePath + '/compile', {
      protocolKey: practiceProfile.protocolKey, form: practiceProfile.form,
      knowledgeStates: {}, accommodations: { neutralReadAloud: false, inputMode: 'SELF' },
    }, 'POST', { 'If-Match': '1' }))
    const { assignmentIds: [practiceRoleId] } = expectOk(await request(teacher, practicePath + '/assign',
      { snapshotHash: practiceFrozen.snapshotHash }, 'POST', { 'If-Match': '2' }))
    const practiceNotice = expectOk(await request(parent, practicePath + '/guardian-notice'))
    expectOk(await request(parent, practicePath + '/guardian-consent', { disclosureHash: practiceNotice.disclosureHash, accepted: true }))
    const practiceRolePath = '/roles/' + practiceRoleId
    const practiceRole = expectOk(await request(primary, practiceRolePath))
    expectOk(await request(primary, practiceRolePath + '/consent', { disclosureHash: practiceRole.notice.disclosureHash, accepted: true }))
    expect(expectOk(await request(primary, practicePath + '/retest'), 202)).toEqual({ status: 'PENDING' })
    const practiceAttempt = expectOk(await request(primary, practiceRolePath + '/start', {}))
    const practiceRuntime = '/composite-attempts/' + practiceAttempt.attemptId + '/v2'
    const practicePage = expectOk(await request(primary, practiceRuntime + '/whole'))
    expectOk(await request(primary, practiceRuntime + '/whole/submit', {
      attemptEpoch: 1, submissionId: randomUUID(), publicationHash: practicePage.publicationHash, slotSetHash: practicePage.slotSetHash, units: {},
    }))
    expect((await request(parent, practicePath + '/retest')).code).toBe(404)
    expect(expectOk(await request(primary, practicePath + '/retest'))).toMatchObject({
      status: 'READY', practice: true,
      previous: { form: restudyEpisode.form, cards: expect.arrayContaining([expect.stringContaining('后测有效 12 题')]) },
      current: { form: practice.form },
    })
  }, 60_000)

})
