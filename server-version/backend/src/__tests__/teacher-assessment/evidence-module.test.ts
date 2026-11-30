import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import { compileEvidenceModule } from '../../modules/teacher-assessment/evidence-module'
import { freezeSituationalRuntimeAtAttemptStart, parseFrozenSituationalRuntimeSnapshot } from '../../modules/assessment-runtime/situational-runtime-snapshot'
import { decryptUnifiedRuntimePayload } from '../../modules/assessment-runtime/security'
import { prepareSituationalFinalSubmission, deriveSituationalFinalFacts } from '../../modules/situational/situational-final-submit.service'
import { deriveSituationalAssignment } from '../../modules/situational/situation-assignment'
import { situationalResponseHistoryIdentities } from '../../modules/situational/situation-research-capture'
import type { SituationalResearchCapture } from '../../modules/situational/situation-scientific-contract'
import type { SituationalResponse } from '../../modules/situational/situation-scoring'
import { validateSituationRuntimeDefinition } from '../../modules/situational/situation-runtime-definition'
import { assertSituationalScorerAvailable } from '../../modules/situational/situation-model-resolver'
import { parseSituationalRawSubmissionPayload } from '../../modules/situational/situational-raw-submission'

const task = { itemId: 'B-example', moduleId: 'B-CREATE', type: 'CREATE_REVISE_OPEN', title: 'Example',
  stem: 'Exercise', stimulus: 'Example scenario', targetSeconds: 90, rubric: 'private rating anchor',
  stages: [{ stageId: 'INITIAL', prompt: 'Write first version', fields: [{ id: 'draft', maxLength: 40 }] },
    { stageId: 'FEEDBACK', text: 'Only show this after the draft is sealed' },
    { stageId: 'REVISION', prompt: 'Write second version', fields: [{ id: 'revision', maxLength: 40 }] }] }
const rowId = 'synthetic-evidence-attempt'
function fixture() {
  const compiled = compileEvidenceModule({ moduleId: task.moduleId, title: 'Demo', items: [task] }, '0'.repeat(64))
  const { definition } = compiled
  const snapshot = freezeSituationalRuntimeAtAttemptStart({ instrumentKey: compiled.moduleId, instrumentVersion: '1.0.0', definition })
  const row = { id: rowId, status: 'IN_PROGRESS', deliveryMode: 'FINAL_ONLY', attemptEpoch: 1, definitionHash: snapshot.definitionHash,
    compiledRuntimeHash: snapshot.compiledRuntimeHash, instrumentVersion: snapshot.instrumentVersion, scoringVersion: snapshot.scoringVersion, startedAt: new Date() }
  const responses: SituationalResponse[] = []
  const events: SituationalResearchCapture['events'] = []
  for (const scene of definition.scenes) {
    const historyIdentity = situationalResponseHistoryIdentities(definition, responses).get(scene.sceneKey)!
    const base = { nodeKey: scene.sceneKey, historyIdentity }
    events.push({ ...base, type: 'NODE_EXPOSED', relativeTimeMs: events.length })
    for (const ch of scene.channels) {
      const value = ch.responseType === 'FREE_TEXT' ? '  ' + ch.channelKey + '📚\n' : 'ACKNOWLEDGED'
      responses.push({ sceneKey: scene.sceneKey, channelKey: ch.channelKey, responseValue: value, responseRevision: 1, historyIdentity })
      events.push({ ...base, type: 'RESPONSE_FIRST_COMMITTED', channelKey: ch.channelKey, responseValue: value, responseRevision: 1, relativeTimeMs: events.length })
    }
    events.push({ ...base, type: 'NODE_CONFIRMED', relativeTimeMs: events.length })
  }
  const assignment = deriveSituationalAssignment(definition, row.id, snapshot.definitionHash)
  const researchCapture: SituationalResearchCapture = { captureVersion: 'situational-capture-v1', definitionHash: snapshot.definitionHash,
    assignmentIdentity: assignment.assignmentIdentity, events }
  const body = { attemptId: row.id, submissionId: 'teacher-evidence-final-001', attemptEpoch: 1, definitionHash: snapshot.definitionHash, responses, researchCapture }
  // FINAL preparation uses the identity columns from the persisted attempt projection.
  const runtime = { row, snapshot } as Parameters<typeof prepareSituationalFinalSubmission>[1]
  return { compiled, snapshot, body, runtime, events }
}

beforeEach(() => vi.stubEnv('DATA_ENCRYPTION_KEY', randomBytes(32).toString('hex')))
afterEach(() => vi.unstubAllEnvs())

describe('teacher evidence through native FINAL', () => {
  it('freezes and round-trips separate original/revised raw fields with zero automatic metrics', () => {
    const { snapshot, body, runtime } = fixture()
    expect(parseFrozenSituationalRuntimeSnapshot(snapshot).snapshotHash).toBe(snapshot.snapshotHash)
    expect(snapshot.compiledRuntime.runtimeCapabilities.aggregateEligible).toBe(false)
    expect(snapshot.compiledRuntime.metricDefinitions).toEqual({})
    const final = deriveSituationalFinalFacts(prepareSituationalFinalSubmission(body, runtime), 'SITUATIONAL_ATTEMPT')
    expect(final.result).toMatchObject({ metrics: [], quality: { status: 'limited', flags: ['raw_capture_only'] } })
    expect(final.canonicalResult.core.metrics).toEqual([])
    const raw = parseSituationalRawSubmissionPayload(decryptUnifiedRuntimePayload(final.encryptedRawPayload))
    expect(raw.responses).toEqual(body.responses)
    expect(raw.researchCapture?.events).toEqual(body.researchCapture.events)
  })
  it('delivers only the exposed stage and keeps authored materials out of the full native runner', () => {
    const { compiled, snapshot, events } = fixture()
    expect(JSON.stringify(snapshot.runnerDefinition)).not.toMatch(/Write first version|Write second version|Only show this|private rating anchor/)
    expect(compiled.currentStage([])?.stageId).toBe('ENTRY')
    expect(compiled.currentStage(events.slice(0, 3))?.stageId).toBe('INITIAL')
    expect(JSON.stringify(compiled.currentStage(events.slice(0, 5)))).not.toContain(task.stages[1].text)
    expect(compiled.currentStage(events.slice(0, 6))?.stem).toBe(task.stages[1].text)
    expect(compiled.currentStage(events)?.stageId).toBeUndefined()
    expect(() => compiled.itemStage('B-example-FEEDBACK')).toThrow('confirmed history')
    expect(() => compiled.currentStage([...events.slice(0, 6), events[4]])).toThrow('locked')
  })
  it('rejects missing confirmations, unexposed feedback, declined acknowledgement and stale assignment at FINAL', () => {
    const { body, runtime, events } = fixture()
    for (const index of [2, 6, 8, events.length - 1]) {
      expect(() => prepareSituationalFinalSubmission({ ...body, researchCapture: { ...body.researchCapture,
        events: events.filter((_, i) => i !== index) } }, runtime)).toThrow()
    }
    expect(() => prepareSituationalFinalSubmission({ ...body, researchCapture: undefined }, runtime)).toThrow()
    expect(() => prepareSituationalFinalSubmission({ ...body, responses: body.responses.map((r, i) => i ? r : { ...r, responseValue: 'DECLINED' }) }, runtime)).toThrow()
    expect(() => prepareSituationalFinalSubmission({ ...body, researchCapture: { ...body.researchCapture, assignmentIdentity: '1'.repeat(64) } }, runtime)).toThrow()
  })
  it('rejects oversized text by UTF-16 length and prohibits silently scoring a capture-only channel', () => {
    const { body, runtime, compiled } = fixture()
    expect(() => prepareSituationalFinalSubmission({ ...body, responses: body.responses.map(r => r.channelKey === 'draft' ? { ...r, responseValue: '📚'.repeat(21) } : r) }, runtime)).toThrow()
    const d = structuredClone(compiled.definition)
    const entry = d.flow.nodes[0]
    if (entry.nodeType !== 'SCENE') throw new Error('Missing entry')
    entry.channelPolicies![0].measurementRole = 'SCORED'
    expect(validateSituationRuntimeDefinition(d).issues.some(i => i.severity === 'error')).toBe(true)
    d.scoring.model!.modelKey = 'AUTHOR_KEY_SUM'
    expect(validateSituationRuntimeDefinition(d).issues.some(i => i.severity === 'error')).toBe(true)
    d.scoring.model!.modelVersion = 'unimplemented'
    expect(() => assertSituationalScorerAvailable(d)).toThrow('Unsupported')
  })
})
