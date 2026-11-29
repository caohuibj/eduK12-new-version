// From server-version/backend, with the isolated app's DATABASE_URL and encryption environment:
// node --import tsx ../e2e/cognitive-third-wave-db-readback.cjs FIXTURE_DIRECTORY [TASK ...]
// fixture.json supplies exact assignment ids. All identities and data are synthetic.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '../backend/src')
const tasks = require('./cognitive-third-wave/tasks.cjs')
const { requireIsolatedReleaseDatabase } = require(path.join(root, '__tests__/integration/integration-env'))
requireIsolatedReleaseDatabase(process.env.DATABASE_URL)
const { prisma } = require(path.join(root, 'config/database'))
const { decryptCognitivePayload } = require(path.join(root, 'modules/cognitive/cognitive.security'))
const { parseCognitiveResultSnapshot } = require(path.join(root, 'modules/cognitive/v2/result-snapshot'))
const { decryptUnifiedRuntimePayload } = require(path.join(root, 'modules/assessment-runtime/security'))
const { parseUnifiedCognitiveRawSubmissionPayload } = require(path.join(root, 'modules/cognitive/unified-raw-submission'))
const { listProfessionalReports } = require(path.join(root, 'modules/cognitive/professional-report.service'))
const { getCognitiveV2TaskDefinition } = require(path.join(root, 'modules/cognitive/v2/registry'))
const { runAuthoritativeScorer } = require(path.join(root, 'modules/cognitive/v2/authoritative-scorer'))
const { getSession, loadCognitiveSessionConfig } = require(path.join(root, 'modules/cognitive/session.service'))

async function main() {
  const [dir, ...selected] = process.argv.slice(2)
  assert.ok(dir, 'Required fixture directory')
  const { assignments } = JSON.parse(fs.readFileSync(path.join(dir, 'fixture.json'), 'utf8'))
  const evidence = {}
  for (const key of selected.length ? selected : Object.keys(tasks)) {
    const identity = assignments[key]
    assert.ok(identity && tasks[key], 'Missing task or synthetic assignment: ' + key)
    const assignment = await prisma.cognitiveAssignment.findUniqueOrThrow({ where: { id: identity.id } })
    const sessions = await prisma.cognitiveSession.findMany({ where: { assignmentId: identity.id, status: 'COMPLETED' } })
    assert.equal(sessions.length, 1, 'Expected one completed attempt for ' + key)
    const [s] = sessions
    const snapshot = parseCognitiveResultSnapshot(decryptCognitivePayload(s.resultSnapshotEncrypted))
    for (const field of ['configVersion', 'engineVersion', 'scoringVersion']) assert.equal(snapshot[field], identity[field])
    assert.equal(snapshot.testType, key)
    assert.equal(snapshot.profile, 'experience')
    assert.equal(snapshot.report.reading.reportVersion, '3.0.0')
    const student = await getSession(s.userId, s.id)
    assert.deepEqual(student.result.report, snapshot.report)
    assert.deepEqual(student.result.metrics, snapshot.metrics)
    const teacher = await listProfessionalReports({ userId: assignment.createdBy, role: 'TEACHER', assignmentId: identity.id, offset: 0 })
    assert.equal(teacher.total, 1)
    assert.deepEqual(teacher.records[0].report, snapshot.report)
    const raw = await prisma.cognitiveRawSubmission.findMany({ where: { sessionId: s.id } })
    let trials
    if (raw.length) {
      assert.equal(raw.length, 1)
      assert.equal(raw[0].trialCount, tasks[key].envelopes)
      trials = parseUnifiedCognitiveRawSubmissionPayload(decryptUnifiedRuntimePayload(raw[0].payloadEncrypted)).trials
    } else {
      const rows = await prisma.cognitiveTrial.findMany({ where: { sessionId: s.id }, orderBy: { trialIndex: 'asc' } })
      trials = rows.map(row => decryptCognitivePayload(row.payloadEncrypted))
    }
    assert.deepEqual(trials.map(t => [t.trialIndex, t.phase]), Array.from({ length: tasks[key].envelopes }, (_, i) => [i, 'test']))
    const definition = getCognitiveV2TaskDefinition(key, identity.engineVersion, identity.scoringVersion)
    const runtime = await loadCognitiveSessionConfig(s.configSnapshotEncrypted)
    assert.ok(definition && runtime.snapshot, 'Missing exact frozen scorer configuration')
    const recomputed = runAuthoritativeScorer({ definition, session: runtime.snapshot, trials, randomSeed: s.randomSeed })
    assert.deepEqual(recomputed.metrics, snapshot.metrics, 'Persisted metrics must reproduce from the original raw trials')
    assert.deepEqual(recomputed.quality.flags, snapshot.quality.flags, 'Persisted quality flags must reproduce from raw trials')
    evidence[key] = { configVersion: snapshot.configVersion, engineVersion: snapshot.engineVersion, scoringVersion: snapshot.scoringVersion,
      profile: snapshot.profile, status: s.status, trialCount: trials.length, storage: raw.length ? 'unified' : 'native-final', rescored: true,
      reportTitle: snapshot.report.title, quality: snapshot.quality.state, metrics: snapshot.metrics }
    console.log(key, s.status, trials.length, snapshot.quality.state)
  }
  const output = selected.length ? 'verified-' + selected.join('-') + '.json' : 'verified.json'
  fs.writeFileSync(path.join(dir, output), JSON.stringify(evidence, null, 2) + '\n')
}
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => prisma.$disconnect())
