import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import express, { type ErrorRequestHandler } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { prisma } from '../../config/database'
import { createMathSupportSelfRouter } from '../../modules/math-learning-support/self.routes'
import { mathSupportManifestHash } from '../../modules/math-learning-support/catalog'
import { loadMathSituationModule } from '../../modules/math-learning-support/situation-materials'
import { decodeCompositeFinalFacts, decodeCompositeFinalRaw } from '../../modules/assessment-runtime/composite-final.codec'
import { AUTH_COOKIE_NAME } from '../../utils/authCookies'
import { generateToken } from '../../utils/jwt'
import { UserRole } from '../../types'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const integration = url && process.env.MATH_SUPPORT_PRIVATE_BANK_DIRECTORY ? it : it.skip
const teacher = { id: randomUUID(), role: UserRole.TEACHER, domain: 'LEGACY' as const }
const trainee = { id: randomUUID(), role: UserRole.STUDENT, domain: 'TRAINING' as const }
const outsider = { id: randomUUID(), role: UserRole.TEACHER, domain: 'LEGACY' as const }
const username = (id: string) => 'math-self-synthetic-' + id
const courseId = randomUUID()
const grants = [
  { grantId: randomUUID(), realm: 'TEACHER', respondentId: teacher.id, band: 'K' },
  { grantId: randomUUID(), realm: 'TRAINING', respondentId: trainee.id, courseId, band: 'H' },
].map(grant => ({ ...grant, manifestHash: mathSupportManifestHash,
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(), retentionDays: 30, retentionNotice: '合成试测保留说明。' }))

let server: ReturnType<ReturnType<typeof express>['listen']> | undefined
let origin: string
beforeAll(async () => {
  if (!url || !process.env.MATH_SUPPORT_PRIVATE_BANK_DIRECTORY) return
  requireIsolatedReleaseDatabase(url)
  await prisma.user.createMany({ data: [teacher, trainee, outsider].map(actor => ({
    id: actor.id, role: actor.role, username: username(actor.id), passwordHash: 'synthetic',
    accountDomain: actor.domain, tokenVersion: 0, mustChangePassword: false,
  })) })
  await prisma.course.create({ data: { id: courseId, creatorId: teacher.id, courseType: 'TRAINING_COURSE',
    status: 'PUBLISHED', title: '合成数学教学培训', courseCode: 'self-' + courseId } })
  const app = express()
  app.use(express.json())
  app.use('/api/teacher/math-support/self', createMathSupportSelfRouter('TEACHER'))
  app.use('/api/training/math-support/self', createMathSupportSelfRouter('TRAINING'))
  app.use(((error, _req, res, _next) => res.status(500).json({ message: error instanceof Error ? error.message : 'unexpected error' })) as ErrorRequestHandler)
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Isolated listener not available')
  origin = 'http://127.0.0.1:' + address.port
})

afterAll(async () => {
  vi.unstubAllEnvs()
  if (server) await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()))
  await prisma.$disconnect()
})

async function request(actor: typeof teacher | typeof trainee, realm: string, suffix = '', payload?: unknown, method = payload ? 'POST' : 'GET',
  commandKey = randomUUID()) {
  const token = generateToken({ userId: actor.id, role: actor.role, username: username(actor.id),
    accountDomain: actor.domain, tokenVersion: 0 })
  const path = '/api/' + realm.toLowerCase() + '/math-support/self'
  const response = await fetch(origin + path + suffix, { method, headers: {
    Cookie: AUTH_COOKIE_NAME + '=' + token, 'Content-Type': 'application/json', 'Idempotency-Key': commandKey,
  }, ...(payload ? { body: JSON.stringify(payload) } : {}) })
  return { status: response.status, body: await response.json() }
}

function data(result: Awaited<ReturnType<typeof request>>, status = 200) {
  expect(result.status, JSON.stringify(result.body)).toBe(status)
  return result.body.data
}

integration('uses private native FINALs for Teacher and Training and rechecks course membership', async () => {
  expect(data(await request(teacher, 'TEACHER'))).toEqual({ options: [] })
  vi.stubEnv('MATH_SUPPORT_SELF_PILOT_GRANTS', JSON.stringify(grants))
  expect(data(await request(outsider, 'TEACHER'))).toEqual({ options: [] })
  expect(data(await request(trainee, 'TRAINING'))).toEqual({ options: [] })
  const membership = await prisma.courseStudent.create({ data: { courseId, studentId: trainee.id, status: 'ACTIVE' } })
  for (const [actor, grant] of [[teacher, grants[0]], [trainee, grants[1]]] as const) {
    const [choice] = data(await request(actor, grant.realm)).options
    expect(choice).toMatchObject({ grantId: grant.grantId, band: grant.band, status: 'INVITED' })
    const commandKey = randomUUID()
    const enrollment = { grantId: grant.grantId, accepted: true, disclosureHash: choice.notice.disclosureHash }
    expect((await request(actor, grant.realm, '/start', { ...enrollment, disclosureHash: '0'.repeat(64) })).status).toBe(409)
    expect((await request(outsider, grant.realm, '/start', enrollment)).status).toBe(404)
    const started = data(await request(actor, grant.realm, '/start', enrollment, 'POST', commandKey))
    expect(data(await request(actor, grant.realm, '/start', enrollment, 'POST', commandKey))).toEqual(started)
    const run = await prisma.mathSupportSelfRun.findUniqueOrThrow({ where: { id: started.runId } })
    expect(run).toMatchObject({ realm: grant.realm, respondentId: actor.id, courseId: grant.courseId ?? null })
    const reportPath = '/runs/' + started.runId + '/report'
    const wholePath = '/composite-attempts/' + started.attemptId + '/v2/whole'
    expect(data(await request(actor, grant.realm, reportPath), 202)).toEqual({ status: 'PENDING' })
    expect((await request(outsider, grant.realm, wholePath)).status).toBe(404)
    expect((await request(actor, grant.realm === 'TEACHER' ? 'TRAINING' : 'TEACHER', wholePath)).status).toBe(404)
    const outline = data(await request(actor, grant.realm, wholePath))
    const template = data(await request(actor, grant.realm, wholePath + '/template/' + outline.templateHash))
    expect(template.units.map((entry: any) => entry.unitType)).toEqual(['FORM_SECTION', 'SCALE', 'SITUATIONAL'])
    expect(JSON.stringify(template)).not.toMatch(/expertKey|correct_option|rationale/)
    const [context, , situation] = template.units
    const bank = loadMathSituationModule(situation.instrumentKey, grant.band as 'K' | 'H')
    const keys = Object.fromEntries(bank.scenes.flatMap(scene => scene.response_type === 'single_choice'
      ? [[scene.scenario_id + ':choice', scene.correct_option_id]]
      : scene.options.map(option => [scene.scenario_id + ':' + option.option_id, 'rating_2'])))
    data(await request(actor, grant.realm, '/composite-attempts/' + started.attemptId + '/v2/checkpoint', {
      attemptEpoch: 1, expectedRevision: 0, drafts: {},
      lockUnit: { slotKey: situation.slotKey, unit: { unitType: 'SITUATIONAL', itemId: situation.itemId, responses: keys } },
    }, 'PUT'))
    const answers = {
      attemptEpoch: 1, submissionId: randomUUID(), publicationHash: outline.publicationHash, slotSetHash: outline.slotSetHash,
      units: { [context.slotKey]: { unitType: 'FORM_SECTION', definitionHash: context.definitionHash, answers: [
        { formItemId: context.slotKey + ':teaching_duration', value: 'under_2w' },
        { formItemId: context.slotKey + ':recent_math_lessons', value: 3 },
      ] } },
    }
    data(await request(actor, grant.realm, wholePath + '/submit', answers))
    expect(data(await request(actor, grant.realm, wholePath + '/submit', answers)).replayed).toBe(true)
    const finals = await prisma.compositeAttemptFinal.findMany({ where: { attemptId: started.attemptId } })
    expect(finals).toHaveLength(1)
    expect(finals[0].organizationId).toBeNull()
    expect(decodeCompositeFinalRaw(finals[0].rawCipher, finals[0].rawHash).units[situation.slotKey]).toMatchObject({ responses: keys })
    expect(decodeCompositeFinalFacts(finals[0].factsCipher, finals[0].factsHash).units[situation.slotKey]).toMatchObject({
      scores: { mathSupportSituation: { scenes: expect.arrayContaining([expect.objectContaining({ mode: 'single_choice', correct: true })]) } },
    })
    const result = data(await request(actor, grant.realm, reportPath))
    expect(result).toMatchObject({ status: 'READY', report: { audience: 'TEACHER_SELF', revision: 1,
      cards: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining('判断依据') })]),
    } })
    expect((await request(outsider, grant.realm, reportPath)).status).toBe(404)
    if (actor === trainee) {
      const trainerList = '/trainer-reports'
      const teacherReport = trainerList + '/' + started.runId
      const sharePath = '/runs/' + started.runId + '/trainer-sharing'
      expect(data(await request(teacher, 'TRAINING', trainerList))).toEqual({ reports: [] })
      expect((await request(teacher, 'TRAINING', teacherReport)).status).toBe(404)
      const offer = data(await request(trainee, 'TRAINING', sharePath))
      expect(offer).toMatchObject({ allowed: false, revision: 0, trainer: username(teacher.id) })
      const command = { disclosureHash: offer.disclosureHash, revision: 0, allowed: true }
      const key = randomUUID()
      expect((await request(outsider, 'TRAINING', sharePath, command)).status).toBe(404)
      expect(data(await request(trainee, 'TRAINING', sharePath, command, 'POST', key))).toEqual({ allowed: true, revision: 1 })
      expect(data(await request(teacher, 'TRAINING', trainerList)).reports).toEqual([
        { id: started.runId, respondent: username(trainee.id), band: 'H', course: '合成数学教学培训' },
      ])
      const disclosed = data(await request(teacher, 'TRAINING', teacherReport))
      expect(disclosed.report).toMatchObject({ audience: 'TRAINER', cards: expect.any(Array) })
      expect(disclosed.report).not.toHaveProperty('sourceRefs')
      expect((await request(outsider, 'TRAINING', teacherReport)).status).toBe(404)
      expect(data(await request(trainee, 'TRAINING', sharePath, { ...command, revision: 1, allowed: false })))
        .toEqual({ allowed: false, revision: 2 })
      expect(data(await request(trainee, 'TRAINING', sharePath, command, 'POST', key))).toEqual({ allowed: true, revision: 1 })
      expect((await request(teacher, 'TRAINING', teacherReport)).status).toBe(404)
      expect(data(await request(teacher, 'TRAINING', trainerList))).toEqual({ reports: [] })
      await prisma.courseStudent.delete({ where: { id: membership.id } })
      expect((await request(actor, grant.realm, reportPath)).status).toBe(404)
    }
  }
}, 60_000)
