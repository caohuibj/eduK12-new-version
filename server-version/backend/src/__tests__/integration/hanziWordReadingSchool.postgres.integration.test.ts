import { loadCognitiveSessionConfig } from '../../modules/cognitive/session.service'
import { runAuthoritativeScorer } from '../../modules/cognitive/v2/authoritative-scorer'
import { getCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { enterFieldObservations } from './field-observation-browser'
import { isFieldKey, itemOrder as fieldItemOrder, items as fieldItems } from '../../modules/cognitive/field-observation/protocol'
import { readFileSync } from 'node:fs'
import { schoolMaterials, type SchoolTask } from '../../modules/cognitive/school-performance/config'
import { promptOrder } from '../../modules/cognitive/school-performance/work-bank'
import { grid, itemOrder } from '../../modules/cognitive/tasks/rapidnaming/protocol'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import type { Server } from 'node:http'
import express from 'express'
import { chromium, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma as db } from '../../config/database'
import { csrfProtection } from '../../middleware/csrf'
import { generateToken } from '../../utils/jwt'
import { SCHOOL_AUTH_COOKIE_NAME, SCHOOL_CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from '../../utils/authCookies'
import authRouter from '../../modules/campus/auth.routes'
import organizationRouter from '../../modules/campus/organization.routes'
import activityRouter from '../../modules/campus/activity.routes'
import runRouter from '../../modules/campus/activity.run.routes'
import compositeRouter from '../../modules/campus/composite.routes'
import reportRouter from '../../modules/campus/report.routes'
import { installCognitiveConfigs } from '../../modules/cognitive/onboarding/install'
import { publishCognitiveConfig } from '../../modules/cognitive/release.service'
import { seeds } from '../../modules/cognitive/tasks/hanziwordreading/seeds'
import { formalOrder, makeConfig, bankVersion } from '../../modules/cognitive/tasks/hanziwordreading/protocol'
import { decryptCognitivePayload } from '../../modules/cognitive/cognitive.security'
import { parseCognitiveResultSnapshot } from '../../modules/cognitive/v2/result-snapshot'
import { parseUnifiedCognitiveRawSubmissionPayload } from '../../modules/cognitive/unified-raw-submission'
import { decryptUnifiedRuntimePayload } from '../../modules/assessment-runtime/security'
import { createTrialEnvelope } from '../../modules/cognitive/v2/trial-envelope'
import { approveCognitiveProfile, previewCognitiveProfileApproval } from '../../modules/assessment-authorization/cognitive-profile-approval'
import { grantEducationCognitiveProfileUse } from '../../modules/assessment-authorization/education-cognitive-profile-use'
import { issueAdminContentRoot } from '../../modules/measurement-content/admin-authority.service'
import { createPrivateTool, updatePrivateTool, freezePrivateTool } from '../../modules/education-tools/private-tool.service'
import { listEducationPublicSources } from '../../modules/education-tools/public-source.catalog'
import { addPrivateCompositionRunTrack } from '../../modules/education-tools/private-tool.run-adapter'
import { setupEducationLibraryRuntimeFixture } from './educationLibraryRuntimeFixture'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from './integration-env'

vi.hoisted(() => { process.env.COGNITIVE_MODULE_ENABLED = 'true' })
const url = integrationDatabaseUrl('RELEASE_INTEGRATION_DATABASE_URL')
const suite = url ? describe : describe.skip
// When a current production build is supplied, the same case runs from the real
// School inbox in Chromium. Without it the service case exercises GET and FINAL directly.
const build = process.env.HANZI_SCHOOL_BROWSER_DIST
const syntheticCsrf = 'synthetic-school-reading-test'
const csrf = { [CSRF_HEADER_NAME]: syntheticCsrf }
const outcomes = ['correct', 'self_corrected', 'error', 'no_response', 'uncertain', 'correct'] as const

async function credentials(id: string) {
  const user = await db.user.findUniqueOrThrow({ where: { id } })
  return generateToken({ userId: id, username: user.username, role: user.role, tokenVersion: user.tokenVersion,
    accountDomain: 'SCHOOL', mfaVerifiedAt: Math.floor(Date.now() / 1000) })
}

type ObserverKey = 'hanziwordreading' | SchoolTask
async function publishObserverRun(key: ObserverKey) {
  const f = await setupEducationLibraryRuntimeFixture({ db, product: 'SCHOOL', responseMode: 'TEACHER_REPORT', publisher: 'PSYCHOLOGY', trackCount: 0, publish: false })
  const examiner = await db.user.findUniqueOrThrow({ where: { id: f.participantUserId } })
  await db.campusAccount.upsert({ where: { userId: examiner.id }, update: {},
    create: { userId: examiner.id, loginName: examiner.username, normalizedLogin: examiner.username.toLowerCase() } })
  const system = f.libraryAdminUserId
  const proof = { tokenVersion: 0, adminVerifiedAt: Math.floor(Date.now() / 1000), adminSessionId: randomUUID() }
  const seed = key === 'hanziwordreading' ? seeds.find(s => s.configVersion === '1.0.0-g1-2-a')! : { testType: key, configVersion: '1.0.0', engineVersion: '1.0.0', scoringVersion: '1.0.0' }
  const { testType, configVersion, engineVersion, scoringVersion } = seed
  const installation = await installCognitiveConfigs(db, { schemaVersion: 1, items: [{ testType, configVersion, engineVersion, scoringVersion }] }, system)
  expect(installation.hasBlocked).toBe(false)
  const configId = installation.rows[0].configId!
  const config = await db.cognitiveTestConfig.findUniqueOrThrow({ where: { id: configId } })
  const releaseId = config.measurementReleaseId ?? (await publishCognitiveConfig(configId, system)).measurementReleaseId!
  const selected = await previewCognitiveProfileApproval(system, configId, 'experience')
  await approveCognitiveProfile(system, configId, 'experience', { requestId: randomUUID(), expectedArtifactHash: selected.artifactHash,
    allowedProducts: ['SCHOOL'], reason: 'Synthetic supervised reading release' }, proof)
  const manager = await db.user.create({ data: { username: 'oralmanager' + randomUUID().slice(0, 8),
    passwordHash: '!synthetic-no-login', role: 'STUDENT', accountDomain: 'TRAINING' } })
  await db.adminEntryGrant.create({ data: { id: randomUUID(), userId: manager.id, entry: 'HUISCHOOL', grantedBy: system } })
  const scope = { product: 'SCHOOL' as const, organizationId: f.organizationId }
  const validFrom = new Date(Date.now() - 60000).toISOString()
  const expiresAt = new Date(Date.now() + 86400000).toISOString()
  const root = await issueAdminContentRoot(system, proof, { requestId: randomUUID(), expectedVersion: 0, reason: 'Synthetic scoped reading distribution',
    grant: { subjectId: manager.id, scope: { product: scope.product, scopeKind: 'ORGANIZATION', scopeId: f.organizationId, resourceKind: 'material', resourceKeys: [releaseId] },
      capabilities: ['material.distribute'], delegableCapabilities: [], remainingDelegationDepth: 0, validFrom, expiresAt } })
  const use = await grantEducationCognitiveProfileUse(manager.id, scope, configId, 'experience', {
    requestId: randomUUID(), userId: f.managerUserId, authorityGrantId: root.grantId, expectedAuthorityVersion: 1,
    artifactHash: selected.artifactHash, configurationName: '教师现场施测 · '+key, validFrom, expiresAt })
  const author = { entry: scope.product, organizationId: f.organizationId, principal: { userId: f.managerUserId, accountDomain: 'SCHOOL' as const } }
  const catalog = await listEducationPublicSources(author, { kind: 'COGNITIVE' })
  const choice = catalog.list.find(s => s.sourceId === configId && s.artifactHash === selected.artifactHash)!
  expect(choice.selectedBinding?.authorizationId).toBe(use.id)
  const draft = await createPrivateTool(author, { kind: 'COMPOSITION', title: '现场施测 · '+key })
  const definition = { schemaVersion: 1, adapterVersion: '1.0.0', administration: { population: 'STUDENT', responseMode: 'TEACHER_REPORT' },
    instruction: '教师按当前测验的说明施测并记录。', blocks: [{ blockId: randomUUID(), instruction: '', source: { provider: 'COGNITIVE_CONFIG', kind: 'COGNITIVE',
      versionId: configId, contentHash: choice.contentHash, profile: 'experience', artifactHash: selected.artifactHash, selectedBinding: choice.selectedBinding } }] }
  const saved = await updatePrivateTool(author, draft.id, { expectedRevision: 1, title: draft.title, definition })
  const fixed = await freezePrivateTool(author, draft.id, { expectedRevision: saved.revision, expectedContentHash: saved.contentHash })
  await addPrivateCompositionRunTrack({ organizationId: f.organizationId, runId: f.runId, actorUserId: f.managerUserId, parent: { kind: 'SCHOOL_ACTIVITY', id: f.workflow.id } }, {
    expectedVersion: f.expectedVersion, privateComposition: { versionId: fixed.id, contentHash: fixed.contentHash },
    subjectSelector: { kind: 'MEMBERSHIP_IDS', membershipIds: [f.subjectMembershipId] },
    respondentSelector: { kind: 'MEMBERSHIP_IDS', membershipIds: [f.participantMembershipId!] }, targetPolicy: { mode: 'HOMEROOM_TEACHER' } })
  await f.open()
  await f.publish()
  const [execution] = await f.executions()
  return { f, executionId: execution.id, run: '/organizations/' + f.organizationId + '/activities/' + f.workflow.id + '/runs/' + f.runId + '/executions/' + execution.id }
}

async function enterCards(page: Page) {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await click('主试填写施测背景')
  await page.getByLabel('学生日常接触普通话的情况').selectOption('regular')
  await page.getByLabel('此前是否接触过本卷材料').selectOption('first')
  await click('进入练习准备')
  for (const label of ['首次读对', '明确未答', '首次读对', '自行改对', '明确读错', '明确未答', '无法可靠判定', '首次读对']) {
    await click('出示字卡')
    const visibleCard = page.locator('.oral-reading__card')
    await visibleCard.waitFor()
    expect(await visibleCard.locator('[lang="zh-CN"]').innerText()).toMatch(/^[\p{Script=Han}]+$/u)
    expect(await page.getByText('接受的普通话读音', { exact: false }).count()).toBe(0)
    expect(await page.getByRole('button', { name: '首次读对', exact: true }).count()).toBe(0)
    await click('收回字卡')
    await click('仅主试查看记录页')
    await click(label)
    if (label === '明确读错') await click('读成其他音节或词语')
    const alternatives = page.getByRole('group', { name: '实际听到的读法' })
    if (await alternatives.count()) await alternatives.getByRole('button').first().click()
    await click('确认本张记录')
  }
}

suite('school teacher-administered hanzi oral reading', () => {
  let server: Server
  let origin: string
  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    const app = express()
    app.use(express.json())
    app.use('/api', csrfProtection)
    app.use('/api/campus/auth', authRouter)
    app.use('/api/campus', organizationRouter, activityRouter, runRouter, compositeRouter, reportRouter)
    if (build) {
      app.use(express.static(resolve(build)))
      app.get('/workspace/tasks', (_req, res) => res.sendFile(resolve(build, 'index.html')))
    }
    app.use((error: { statusCode?: number; code?: string; message: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) =>
      res.status(error.statusCode ?? 500).json({ code: error.code, message: error.message }))
    server = app.listen(0, '127.0.0.1')
    await new Promise<void>(done => server.once('listening', done))
    origin = 'http://127.0.0.1:' + (server.address() as { port: number }).port
  })
  afterAll(async () => {
    if (server) { server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())) }
    await db.$disconnect()
  })
  it.each<ObserverKey>(['hanziwordreading', ...Object.keys(schoolMaterials) as SchoolTask[]])('binds %s to the assigned student and teacher, stores scored observations and withholds observer results', async (key) => {
    const golden = key === 'hanziwordreading' ? null : JSON.parse(readFileSync(resolve('src/modules/cognitive/tasks', key, 'fixtures/1.0.0-1.0.0.json'), 'utf8')).cases[0]
    const { f, executionId, run } = await publishObserverRun(key)
    const actor = f.participantUserId
    async function request(id: string, path: string, body?: unknown) {
      const token = await credentials(id)
      const response = await fetch(origin + '/api/campus' + path, { method: body === undefined ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json', ...csrf, cookie: SCHOOL_AUTH_COOKIE_NAME + '=' + token + '; ' + SCHOOL_CSRF_COOKIE_NAME + '=' + syntheticCsrf },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
      const value = await response.json() as { data: any; message?: string }
      return { status: response.status, data: value.data, message: value.message }
    }
    expect([403, 404]).toContain((await request(f.subjectUserId, run + '/start', {})).status)
    expect([403, 404]).toContain((await request(f.managerUserId, run + '/start', {})).status)
    const inbox = await request(actor, '/my/teacher-run-tasks?organizationId=' + f.organizationId)
    expect(inbox.status, inbox.message).toBe(200)
    const task = inbox.data.list.find((row: { executionId: string }) => row.executionId === executionId)
    expect(task).toBeDefined()
    let finalPath: string
    let finalPayload: unknown

    if (build && (key === 'hanziwordreading' || isFieldKey(key))) {
      const schoolOrigin = origin.replace('127.0.0.1', 'school.eduk12.top')
      const browser = await chromium.launch({ executablePath: process.env.COGNITIVE_E2E_BROWSER_EXECUTABLE,
        args: ['--host-resolver-rules=MAP school.eduk12.top 127.0.0.1', '--no-proxy-server'] })
      const page = await browser.newPage()
      const failures: string[] = []
      page.on('response', response => {
        if (response.status() >= 400) failures.push(response.status() + ' ' + new URL(response.url()).pathname)
      })
      try {
        await page.route('**/*', route => new URL(route.request().url()).origin === schoolOrigin ? route.continue() : route.abort())
        await page.context().addCookies([
          { name: SCHOOL_AUTH_COOKIE_NAME, value: await credentials(actor), url: schoolOrigin, httpOnly: true },
          { name: SCHOOL_CSRF_COOKIE_NAME, value: syntheticCsrf, url: schoolOrigin },
        ])
        await page.goto(schoolOrigin + '/workspace/tasks?organizationId=' + f.organizationId)
        await page.getByRole('button', { name: '开始／继续教师观察测评' }).click()
        if (task.consentRequired) await page.getByRole('checkbox').check()
        await page.getByRole('button', { name: '开始或继续正式测评' }).click()
        const childRead = page.waitForResponse(r => r.request().method() === 'GET' && /\/items\/[^/]+\/cognitive\/[^/?]+$/.test(new URL(r.url()).pathname))
        await page.getByRole('button', { name: '开始/继续认知任务' }).click()
        const loaded = await childRead
        expect(loaded.status()).toBe(200)
        const delivered = (await loaded.json()).data
        expect(delivered.examinerAdministration).toBe('TEACHER_OBSERVED_STUDENT')
        const [submitted] = await Promise.all([
          page.waitForResponse(r => r.request().method() === 'POST' && /\/cognitive\/[^/]+\/submit$/.test(new URL(r.url()).pathname)),
          isFieldKey(key) ? enterFieldObservations(page, key, delivered.randomSeed, golden.input.trials[0].payload) : enterCards(page),
        ])
        expect(submitted.status()).toBe(200)
        expect((await submitted.json()).data).toMatchObject({ completed: true, feedbackDeferred: true, replayed: false })
        finalPath = new URL(submitted.url()).pathname.replace(/^\/api\/campus/, '')
        finalPayload = submitted.request().postDataJSON()
        await page.getByRole('heading', { name: '校园认知测评已完成' }).waitFor()
        await page.getByRole('button', { name: '返回校园活动', exact: true }).click()
      } catch (cause) {
        throw new Error('School observer browser stopped at ' + new URL(page.url()).pathname + '. ' +
          failures.join(', ') + '\n' + (await page.locator('body').innerText()).slice(-1200), { cause })
      } finally { await browser.close() }
    } else {
      if (task.consentRequired) expect((await request(actor, run + '/consent/accept', {})).status).toBe(200)
      const start = await request(actor, run + '/start', {})
      expect(start.status, start.message).toBe(200)
      const parent = '/composite-attempts/' + start.data.runtimeBindingRef
      const state = await request(actor, parent + '?view=current-unit')
      expect(state.status, state.message).toBe(200)
      const item = state.data.currentItem, child = item.cognitiveSession
      const childPath = parent + '/items/' + item.id + '/cognitive/' + child.sessionId
      expect([403, 404]).toContain((await request(f.subjectUserId, childPath)).status)
      const session = await request(actor, childPath)
      expect(session.status, session.message).toBe(200)
      expect(session.data.examinerAdministration).toBe('TEACHER_OBSERVED_STUDENT')
      const trials = (() => {
        if (key !== 'hanziwordreading') {
          const payload = structuredClone(golden.input.trials[0].payload)
          const seed = session.data.randomSeed
          if (isFieldKey(key)) {
            const item = fieldItemOrder(key, seed)[0]
            const plan = fieldItems(key, seed, item, payload.setup.hand)
            const byId = new Map(payload.entries.map((entry: { id: string }) => [entry.id, entry]))
            payload.item = item
            payload.entries = plan.map(stimulus => {
              if (key === 'modelconstruction') {
                return { id: stimulus.id, status: 'observed', values: stimulus.model!.map(String) }
              }
              return byId.get(stimulus.id)
            })
            return [createTrialEnvelope({ trialIndex: 0, phase: 'test', startedAtPerfMs: 1, endedAtPerfMs: 21000, payload })]
          }
          payload.item = key === 'rapidnaming' ? itemOrder(seed)[0] : promptOrder(key, seed)[0]
          if (key === 'rapidnaming') payload.icons = grid(seed, payload.item)
          return [createTrialEnvelope({ trialIndex: 0, phase: 'test', startedAtPerfMs: 1, endedAtPerfMs: 1 + payload.elapsedMs, payload })]
        }
        const frozen = makeConfig('g1-2', 'A', 'experience')
        const cards = formalOrder(frozen, session.data.randomSeed)
        return cards.map((card, trialIndex) => {
          const outcome = outcomes[trialIndex]
          return createTrialEnvelope({ trialIndex, phase: 'test', startedAtPerfMs: trialIndex * 2000, endedAtPerfMs: trialIndex * 2000 + 1000,
            payload: { phase: 'test', itemId: card.id, gradeBand: 'g1-2', form: 'A', bankVersion, outcome,
              acceptedReading: outcome === 'correct' || outcome === 'self_corrected' ? 0 : null,
              errorKind: outcome === 'error' ? 'syllable_or_word' : null, background: { mandarinExposure: 'regular', priorForm: 'first' } } })
        })
      })()
      const body = { submissionId: randomUUID(), attemptEpoch: state.data.attemptEpoch, definitionHash: child.definitionHash, contextSnapshotHash: state.data.contextSnapshotHash, trials }
      expect([403, 404]).toContain((await request(f.subjectUserId, childPath + '/submit', body)).status)
      const final = await request(actor, childPath + '/submit', body)
      expect(final.status, final.message).toBe(200)
      expect(final.data).toMatchObject({ completed: true, replayed: false, feedbackDeferred: true })
      finalPath = childPath + '/submit'
      finalPayload = body
    }
    expect([403, 404]).toContain((await request(f.subjectUserId, finalPath, finalPayload)).status)
    const replay = await request(actor, finalPath, finalPayload)
    expect(replay.status, replay.message).toBe(200)
    expect(replay.data).toMatchObject({ completed: true, replayed: true, feedbackDeferred: true })

    const [assignment] = await db.$queryRaw<Array<{ parentId: string; student: string; teacher: string; perspective: string }>>`
      SELECT p.id AS "parentId",p.subject_user_id AS student,p.respondent_user_id AS teacher,r.perspective FROM assessment_run_executions e
      JOIN relational_assessment_assignments r ON r.id=e.relational_assignment_id JOIN composite_assessment_attempts p ON p.assignment_ref=r.id WHERE e.id=${executionId}`
    expect(assignment).toMatchObject({ student: f.subjectUserId, teacher: actor, perspective: 'OBSERVER_REPORT' })
    const stored = await db.cognitiveSession.findFirstOrThrow({ where: { compositeAttemptId: assignment.parentId, testType: key }, include: { rawSubmissions: true } })
    expect(stored).toMatchObject({ userId: actor, status: 'COMPLETED', configVersion: key === 'hanziwordreading' ? '1.0.0-g1-2-a' : '1.0.0' })
    expect(stored.rawSubmissions).toHaveLength(1)
    expect(stored.rawSubmissions[0].trialCount).toBe(golden ? 1 : 6)
    const raw = parseUnifiedCognitiveRawSubmissionPayload(decryptUnifiedRuntimePayload(stored.rawSubmissions[0].payloadEncrypted))
    const result = parseCognitiveResultSnapshot(decryptCognitivePayload(stored.resultSnapshotEncrypted!))
    if (isFieldKey(key)) {
      const runtime = await loadCognitiveSessionConfig(stored.configSnapshotEncrypted)
      const definition = getCognitiveV2TaskDefinition(key, stored.engineVersion, stored.scoringVersion)
      if (!runtime.snapshot || !definition) throw Error('Missing frozen field-observation identity')
      const replayedScore = runAuthoritativeScorer({ definition, session: runtime.snapshot, trials: raw.trials, randomSeed: stored.randomSeed! })
      expect(replayedScore.metrics).toEqual(result.metrics)
      expect(replayedScore.quality.flags).toEqual(result.quality.flags)
    }
    if (golden) {
      expect(raw.trials[0].phase).toBe('test')
      expect(raw.trials[0].payload).toMatchObject({ status: golden.input.trials[0].payload.status })
      expect(result).toMatchObject({testType:key,profile:'experience',metrics:golden.expected.metrics,quality:{flags:golden.expected.qualityFlags}})
    } else {
      expect(raw.trials.map(trial => ({ phase: trial.phase, outcome: (trial.payload as { outcome: string }).outcome })))
        .toEqual(outcomes.map(outcome => ({ phase: 'test', outcome })))
      expect(result).toMatchObject({ testType: 'hanziwordreading', configVersion: '1.0.0-g1-2-a', profile: 'experience',
        quality: { flags: { uncertainRatings: true } }, report: { reading: { reportVersion: '3.0.0' } } })
      expect(result.metrics).toMatchObject({ acceptedCount: 3, countableCount: 5, acceptedRate: 0.6,
        firstCorrectCount: 2, selfCorrectedCount: 1, errorCount: 1, noResponseCount: 1, uncertainCount: 1 })
    }
    const state = await request(actor, '/composite-attempts/' + assignment.parentId + '?view=current-unit')
    expect(state.data.status).toBe('COMPLETED')
    const feedback = '/run-executions/' + executionId + '/feedback'
    const receipt = await request(actor, feedback)
    expect(receipt.status, receipt.message).toBe(200)
    expect(receipt.data.state).toBe('COMPLETION_ONLY')
    expect(JSON.stringify(receipt.data)).not.toMatch(/acceptedRate|selfCorrectedCount|readings|rawTrials|metricsEncrypted/)
    expect((await request(f.subjectUserId, feedback)).status).toBe(404)
    await db.$executeRaw`UPDATE relational_assessment_assignments SET revoked_at=clock_timestamp()
      WHERE id=(SELECT relational_assignment_id FROM assessment_run_executions WHERE id=${executionId})`
    expect([403, 404]).toContain((await request(actor, finalPath.slice(0, -'/submit'.length))).status)
    expect([403, 404]).toContain((await request(actor, finalPath, finalPayload)).status)
    expect(await db.cognitiveRawSubmission.count({ where: { sessionId: stored.id } })).toBe(1)
  }, 150000)
})
