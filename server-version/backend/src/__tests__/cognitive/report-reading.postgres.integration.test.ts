import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Prisma, PrismaClient } from '@prisma/client'
import { integrationDatabaseUrl } from '../integration/integration-env'
import { freezeAssignmentProfile } from '../../modules/cognitive/profile-freeze'
import { requireCognitiveRegistryEntry } from '../../modules/cognitive/cognitive.registry'
import { createTrialEnvelope } from '../../modules/cognitive/v2/trial-envelope'
import { decryptCognitivePayload } from '../../modules/cognitive/cognitive.security'
import { UserRole } from '../../types'
import { cognitiveSeeds } from '../../modules/cognitive/generated/seeds'
import { formalPlan } from '../../modules/cognitive/tasks/ant/protocol'
import { parseEnumerationConfig } from '../../modules/cognitive/tasks/enumeration/schema'
import { enumerationRecord } from '../../modules/cognitive/tasks/enumeration/__tests__/records'
import { formalItems } from '../../modules/cognitive/tasks/perceptual-confidence/protocol'
import type { ThreeLayerReport } from '../../modules/cognitive/v2/report'

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip
let db: PrismaClient
let userId: string
let teacherId: string
let courseId: string
const assignments: string[] = []
const insertedConfigs: string[] = []
let createSession: typeof import('../../modules/cognitive/session.service')['createSession']
let getSession: typeof import('../../modules/cognitive/session.service')['getSession']
let readConfig: typeof import('../../modules/cognitive/session.service')['readCognitiveSessionConfig']
let submit: typeof import('../../modules/cognitive/final-submit.service')['submitCognitiveSessionFinal']

suite('report reading on real final submission and persisted results', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = url!
    process.env.DATA_ENCRYPTION_KEY = '1'.repeat(64)
    process.env.DATA_PSEUDONYM_KEY = '2'.repeat(64)
    db = (await import('../../config/database')).prisma
    const service = await import('../../modules/cognitive/session.service')
    createSession = service.createSession; getSession = service.getSession; readConfig = service.readCognitiveSessionConfig
    submit = (await import('../../modules/cognitive/final-submit.service')).submitCognitiveSessionFinal
    const user = await db.user.create({ data: { username: `report-reading-${randomUUID()}`, passwordHash: 'integration-unused', role: 'STUDENT' } })
    userId = user.id
    teacherId = (await db.user.create({ data: { username: `report-teacher-${randomUUID()}`, passwordHash: 'integration-unused', role: 'TEACHER' } })).id
    const course = await db.course.create({ data: { title: 'Report reading integration', courseCode: `RR-${randomUUID()}`, creatorId: teacherId } })
    courseId = course.id
    await db.courseStudent.create({ data: { courseId, studentId: userId, status: 'ACTIVE' } })
  })
  afterAll(async () => {
    if (!db) return
    const sessions = await db.cognitiveSession.findMany({ where: { assignmentId: { in: assignments } }, select: { id: true } })
    const sessionIds = sessions.map(s => s.id)
    await db.cognitiveTrial.deleteMany({ where: { sessionId: { in: sessionIds } } })
    await db.cognitiveSession.deleteMany({ where: { id: { in: sessionIds } } })
    await db.cognitiveAssignment.deleteMany({ where: { id: { in: assignments } } })
    await db.cognitiveTestConfig.deleteMany({ where: { id: { in: insertedConfigs } } })
    if (courseId) { await db.courseStudent.deleteMany({ where: { courseId } }); await db.course.delete({ where: { id: courseId } }) }
    if (userId) await db.user.delete({ where: { id: userId } })
    if (teacherId) await db.user.delete({ where: { id: teacherId } })
    await db.$disconnect()
  })
  it('saves an authorized examiner supplement without changing the submitted responses or report', async () => {
    const { fluencyReview } = await import('../../modules/cognitive/fluency-review.service')
    const { listProfessionalReports } = await import('../../modules/cognitive/professional-report.service')
    const { buildSemanticfluencyRounds } = await import('../../modules/cognitive/tasks/semanticfluency/prng')
    const seed = cognitiveSeeds.find(s => s.testType === 'semanticfluency' && s.engineVersion === '1.1.0')!
    const inserted = await db.cognitiveTestConfig.createMany({skipDuplicates:true, data:[{
      testType:seed.testType, configVersion:seed.configVersion, engineVersion:seed.engineVersion, scoringVersion:seed.scoringVersion,
      name:seed.name, config:seed.config as Prisma.InputJsonValue, status:'PUBLISHED',
    }]})
    const config = await db.cognitiveTestConfig.findUniqueOrThrow({where:{testType_configVersion:{testType:seed.testType, configVersion:seed.configVersion}}})
    if(inserted.count) insertedConfigs.push(config.id)
    const entry = requireCognitiveRegistryEntry(seed.testType, seed.engineVersion, seed.scoringVersion)
    const {resolvedConfig: _cfg, ...freeze} = freezeAssignmentProfile({entry, baseConfig:config.config, profile:'experience'})
    const assignment = await db.cognitiveAssignment.create({data:{courseId, createdBy:teacherId, configId:config.id, title:seed.name, status:'PUBLISHED',publishedAt:new Date(),...freeze}})
    assignments.push(assignment.id)
    const runner = await createSession(userId, assignment.id)
    const session = await db.cognitiveSession.findUniqueOrThrow({where:{id:runner.sessionId}})
    const snapshot = readConfig(session.configSnapshotEncrypted).snapshot!
    const trials = buildSemanticfluencyRounds(session.randomSeed,2).map(({category},n) => createTrialEnvelope({
      trialIndex:n, phase:'test', startedAtPerfMs:n*45000, endedAtPerfMs:(n+1)*45000,
      payload:{category, responses:category==='animals'?['水獭','水豚','海马','蚯蚓']:[], interrupted:false,responseDurationMs:45000},
    }))
    const submitInput = {sessionId:session.id,submissionId:randomUUID(),attemptEpoch:1,definitionHash:snapshot.configHash,contextSnapshotHash:null,trials}
    await submit(userId,submitInput)
    const teacher={userId:teacherId,role:UserRole.TEACHER}
    const page=await listProfessionalReports({...teacher, assignmentId:assignment.id,offset:0})
    const locator={record:page.records[0].reportId,finishedAt:page.records[0].finishedAt!}
    const read=()=>fluencyReview(teacher,assignment.id,locator)
    expect(await read()).toMatchObject({revision:0,confirmed:3,pending:1})
    await expect(fluencyReview({userId,role:UserRole.TEACHER},assignment.id,locator)).rejects.toMatchObject({statusCode:403})
    await expect(fluencyReview(teacher,assignment.id,{...locator,record:'CR-000000000000000000000000'})).rejects.toMatchObject({statusCode:403})
    const input={...locator,revision:0,decisions:[{category:'animals' as const,word:'水豚',verdict:'included' as const}]}
    const parallelWrites = await Promise.all([fluencyReview(teacher,assignment.id,locator,input), fluencyReview(teacher,assignment.id,locator,input)])
    for (const result of parallelWrites) expect(result).toMatchObject({revision:1,confirmed:4,pending:0})
    expect(await fluencyReview(teacher,assignment.id,locator,input)).toMatchObject({revision:1,confirmed:4})
    await expect(fluencyReview(teacher,assignment.id,locator,{...input,decisions:[]})).rejects.toMatchObject({statusCode:409})
    expect((await submit(userId,submitInput)).replayed).toBe(true)
    expect((await listProfessionalReports({...teacher,assignmentId:assignment.id,offset:0})).records[0].report).toEqual(page.records[0].report)
    expect(await read()).toMatchObject({revision:1,confirmed:4,pending:0})
  })
  it.each([18, 5])('freezes the %i/20 response report, replays it and enforces ownership', async valid => {
    const config = await db.cognitiveTestConfig.findFirstOrThrow({ where: { testType: 'reaction', configVersion: '1.1.0' } })
    const entry = requireCognitiveRegistryEntry('reaction', '1.0.0', '1.1.0')
    const frozen = freezeAssignmentProfile({ entry, baseConfig: config.config, profile: 'standard' })
    const { resolvedConfig: _resolvedConfig, ...frozenColumns } = frozen
    const assignment = await db.cognitiveAssignment.create({ data: { courseId, configId: config.id, createdBy: teacherId, title: 'Report reading fixture', status: 'PUBLISHED', publishedAt: new Date(), ...frozenColumns } })
    assignments.push(assignment.id)
    const runner = await createSession(userId, assignment.id)
    const session = await db.cognitiveSession.findUniqueOrThrow({ where: { id: runner.sessionId } })
    const snapshot = readConfig(session.configSnapshotEncrypted).snapshot!
    const trials = Array.from({ length: 20 }, (_, index) => createTrialEnvelope({ trialIndex: index, phase: 'test', payload: { foreperiodMs: 800, rtMs: index < valid ? 300 + index : null, prematureCount: 0, interrupted: false, inputMode: 'pointer' }, startedAtPerfMs: index * 3000, endedAtPerfMs: index * 3000 + 1100 }))
    const input = { sessionId: session.id, submissionId: `reading-${randomUUID()}`, attemptEpoch: 1, definitionHash: snapshot.configHash, contextSnapshotHash: null, trials }
    const result = await submit(userId, input)
    const report = result.response.report as { schemaVersion: number; reading: { interpretation: { state: string }; visuals: unknown[] }; headline: Array<{ key: string }> }
    expect(report.schemaVersion).toBe(2)
    expect(report.reading.interpretation.state).toBe(valid === 18 ? 'available' : 'withheld')
    expect(report.headline.some(m => m.key === 'medianRtMs')).toBe(valid === 18)
    const replay = await submit(userId, input)
    expect(replay.replayed).toBe(true)
    expect(replay.response.report).toEqual(report)
    const persisted = await db.cognitiveSession.findUniqueOrThrow({ where: { id: session.id } })
    expect(decryptCognitivePayload<{ report: unknown }>(persisted.resultSnapshotEncrypted!).report).toEqual(report)
    const history = await getSession(userId, session.id)
    expect(history.result!.report).toEqual(report)
    await expect(getSession('someone-else', session.id)).rejects.toMatchObject({ statusCode: 403 })
    const { listProfessionalReports } = await import('../../modules/cognitive/professional-report.service')
    const staff = await listProfessionalReports({ userId: teacherId, role: UserRole.TEACHER, assignmentId: assignment.id, offset: 0 })
    expect(staff.records[0].report).toEqual(report)
    expect(staff.records[0].reportId).toMatch(/^CR-[A-F0-9]{24}$/)
    expect(staff.records[0].finishedAt).toBe(decryptCognitivePayload<{ completedAt: string }>(persisted.resultSnapshotEncrypted!).completedAt)
    expect(JSON.stringify(staff)).not.toContain(userId)
    expect(JSON.stringify(staff)).not.toContain(session.id)
    const { auditPublishedCognitiveReports } = await import('../../modules/cognitive/report-rollout-audit')
    const coverage = await auditPublishedCognitiveReports(db, 'disposable-local-postgres')
    expect(coverage.assignments.find(row => row.assignmentId === assignment.id)?.state).toBe('current_two_audiences')
    expect((await db.cognitiveAssignment.findUniqueOrThrow({ where: { id: assignment.id } })).resolvedReportSnapshotEncrypted).toBe(assignment.resolvedReportSnapshotEncrypted)
    await expect(listProfessionalReports({ userId: userId, role: UserRole.TEACHER, assignmentId: assignment.id, offset: 0 })).rejects.toMatchObject({ statusCode: 403 })
    await expect(listProfessionalReports({ userId, role: UserRole.STUDENT, assignmentId: assignment.id, offset: 0 })).rejects.toMatchObject({ statusCode: 403 })
  })
  it.each([
    ['ant', 'complete'], ['ant', 'missing spatial cues'],
    ['enumeration', 'complete'], ['enumeration', 'fractional errors'], ['enumeration', 'all interrupted'],
    ['perceptual-confidence', 'one observed rating'], ['perceptual-confidence', 'no ratings'],
    ['perceptual-confidence', 'no judgments'],
  ] as const)('returns the same frozen %s report to learner and teacher after FINAL (%s)', async (testType, scenario) => {
    const seed = cognitiveSeeds.find(candidate => candidate.testType === testType &&
      candidate.configVersion === (testType === 'ant' ? '2.0.0' : '1.0.0'))!
    const identity = { testType, configVersion: seed.configVersion }
    const inserted = await db.cognitiveTestConfig.createMany({
      data: [{ ...seed, config: seed.config as Prisma.InputJsonObject }], skipDuplicates: true,
    })
    const config = await db.cognitiveTestConfig.findUniqueOrThrow({ where: { testType_configVersion: identity } })
    if (inserted.count === 1) insertedConfigs.push(config.id)
    const entry = requireCognitiveRegistryEntry(testType, seed.engineVersion, seed.scoringVersion)
    const profile = testType === 'ant' ? 'research' : 'experience'
    const { resolvedConfig, ...freeze } = freezeAssignmentProfile({ entry, baseConfig: config.config, profile })
    const assignment = await db.cognitiveAssignment.create({ data: {
      courseId, createdBy: teacherId, configId: config.id, title: seed.name,
      status: 'PUBLISHED', publishedAt: new Date(), ...freeze,
    } })
    assignments.push(assignment.id)

    const runner = await createSession(userId, assignment.id)
    const session = await db.cognitiveSession.findUniqueOrThrow({ where: { id: runner.sessionId } })
    const snapshot = readConfig(session.configSnapshotEncrypted).snapshot!
    const total = (resolvedConfig as { totalTrials: number }).totalTrials
    let payloads: unknown[]
    if (testType === 'ant') {
      payloads = formalPlan(session.randomSeed, total).map(stimulus => {
        const targetOnMs = stimulus.preCueMs + 500
        const cueDelay = { none: 40, central: 20, double: 0, spatial_valid: 0 }[stimulus.cue]
        const atMs = targetOnMs + 400 + cueDelay + (stimulus.flanker === 'incongruent' ? 60 : 0)
        return {
          ...stimulus, cueOnMs: stimulus.preCueMs, cueOffMs: stimulus.preCueMs + 100,
          targetOnMs, targetOffMs: atMs, endMs: 4000,
          answer: { direction: stimulus.direction, input: 'keyboard', atMs },
          premature: false, interrupted: scenario === 'missing spatial cues' && stimulus.cue === 'spatial_valid',
        }
      })
    } else if (testType === 'enumeration') {
      const protocol = parseEnumerationConfig(snapshot.config)
      const offsets = scenario === 'fractional errors' ? [1, -2] : []
      payloads = Array.from({ length: total }, (_, index) =>
        enumerationRecord(protocol, session.randomSeed, index, offsets[index] ?? 0, scenario === 'all interrupted'))
    } else {
      const judged = scenario !== 'no judgments'
      const rated = scenario === 'one observed rating'
      payloads = formalItems(session.randomSeed, total).map(item => ({
        stimulusId: item.stimulusId, exposureMs: 200, choice: judged ? item.target : null,
        judgmentMs: judged ? 550 : null, choiceInput: judged ? 'keyboard' : null,
        confidence: rated ? 2 : null, confidenceMs: rated ? 400 : null, confidenceInput: rated ? 'keyboard' : null,
        interrupted: false,
      }))
    }
    const trials = payloads.map((payload, trialIndex) => createTrialEnvelope({
      phase: 'test', trialIndex, payload, startedAtPerfMs: trialIndex * 4000, endedAtPerfMs: (trialIndex + 1) * 4000,
    }))
    const input = { sessionId: session.id, submissionId: randomUUID(), attemptEpoch: 1,
      definitionHash: snapshot.configHash, contextSnapshotHash: null, trials }
    const submitted = await submit(userId, input)
    expect(submitted.replayed).toBe(false)
    const report = submitted.response.report as unknown as ThreeLayerReport
    const reading = report.reading!
    expect(report.method).toMatchObject({ ...identity, engineVersion: seed.engineVersion, scoringVersion: seed.scoringVersion, profile })
    expect(reading.popular?.concept).toBeTruthy()
    expect(reading.professional?.procedure).toBeTruthy()
    expect(reading.professional?.confounders.length).toBeGreaterThan(0)
    const metrics = Object.fromEntries(report.detail.map(metric => [metric.key, metric.value]))
    const omitted = reading.interpretation.withheldMetricKeys
    if (testType === 'ant') {
      expect(metrics.alertingMeanRtDifferenceMs).toBe(40)
      expect(metrics.conflictMeanRtDifferenceMs).toBe(60)
      if (scenario === 'missing spatial cues') {
        expect(omitted).toContain('orientingMeanRtDifferenceMs')
        expect(metrics).not.toHaveProperty('orientingMeanRtDifferenceMs')
      } else {
        expect(metrics.orientingMeanRtDifferenceMs).toBe(20)
      }
    } else if (scenario === 'complete') {
      expect(metrics.overallAccuracy).toBe(1)
      expect(metrics.meanAbsoluteError).toBe(0)
    } else if (scenario === 'fractional errors') {
      expect(metrics).toMatchObject({ overallAccuracy: 0.92, meanAbsoluteError: 0.12, signedMeanError: -0.04 })
      expect(report.user.find(metric => metric.key === 'meanAbsoluteError')?.formatted).toBe('0.12')
      expect(reading.feedback.summary).toContain('平均相差 0.12 个点')
      const expert = reading.professional!.metrics
      expect(expert.find(metric => metric.key === 'meanAbsoluteError')?.formatted).toBe('0.12')
      expect(expert.find(metric => metric.key === 'signedMeanError')?.formatted).toBe('-0.04')
    } else if (scenario === 'one observed rating') {
      expect(metrics.pairedCount).toBe(total)
      expect(metrics.confidence2Accuracy).toBe(1)
      expect(omitted).toContain('confidence1Accuracy')
      expect(metrics).not.toHaveProperty('confidence1Accuracy')
      expect([...report.headline, ...report.user].map(metric => metric.key)).toContain('judgmentAccuracy')
      expect(reading.visuals.flatMap(visual => visual.points)).toEqual([{
        label: '2档判断正确率', value: 1,
      }])
    } else if (scenario === 'no ratings') {
      expect(reading.interpretation.state).toBe('withheld')
      expect(report.qualityState).toBe('limited')
      expect(metrics).toEqual({ judgedCount: total, judgmentAccuracy: 1 })
      expect(omitted).toContain('confidence2Accuracy')
      expect(reading.visuals).toEqual([])
    } else {
      expect(reading.interpretation.state).toBe('withheld')
      expect(report.qualityState).toBe('invalid')
      expect([report.headline, report.user, report.detail, reading.visuals, reading.professional!.metrics]).toEqual([[], [], [], [], []])
    }
    for (const shown of [...report.headline, ...report.user, ...report.detail, ...reading.professional!.metrics]) {
      expect(omitted).not.toContain(shown.key)
    }

    const stored = await db.cognitiveSession.findUniqueOrThrow({ where: { id: session.id } })
    expect(decryptCognitivePayload<{ report: unknown }>(stored.resultSnapshotEncrypted!).report).toEqual(report)
    const replay = await submit(userId, input)
    expect(replay.replayed).toBe(true)
    expect(replay.response.report).toEqual(report)
    expect((await getSession(userId, session.id)).result!.report).toEqual(report)
    const { listProfessionalReports } = await import('../../modules/cognitive/professional-report.service')
    const staff = await listProfessionalReports({ userId: teacherId, role: UserRole.TEACHER, assignmentId: assignment.id, offset: 0 })
    expect(staff.records[0].report).toEqual(report)
    expect(staff.records[0].references).toEqual([])
  })

})
