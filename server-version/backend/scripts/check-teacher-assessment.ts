// Usage: tsx scripts/check-teacher-assessment.ts /private/path/to/teacher_assessment_devkit
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadTeacherBank } from '../src/modules/teacher-assessment/release.manifest'
import { compileFixedChoiceModule, projectChoiceItem } from '../src/modules/teacher-assessment/bank.compiler'
import { aggregateGroup } from '../src/modules/teacher-assessment/derived-scoring'
import { confidenceFacts } from '../src/modules/teacher-assessment/confidence'
import { factsFromNativeChoices } from '../src/modules/teacher-assessment/native-choice-facts'
import { projectDynamicCase, scoreDynamicCase } from '../src/modules/teacher-assessment/dynamic-case'
import type { SituationalRawSubmissionPayloadV1 } from '../src/modules/situational/situational-raw-submission'

import { freezeSituationalRuntimeAtAttemptStart, parseFrozenSituationalRuntimeSnapshot } from '../src/modules/assessment-runtime/situational-runtime-snapshot'
import { deriveAuthoritativeSituationalTrajectory, projectReachableSituationDefinitionForScoring } from '../src/modules/situational/situation-trajectory'
import { scoreSituationalModel } from '../src/modules/situational/situation-model-resolver'
import type { SituationalResearchCapture } from '../src/modules/situational/situation-scientific-contract'
import { evidenceModuleIds } from '../src/modules/teacher-assessment/evidence-module'

import { checkTeacherRatings } from './check-teacher-rating'
import { checkNewTeacherLearning, checkDevelopmentLearning } from './check-teacher-learning'

import { verifySupplementary, verifyNativeDecisions } from './check-teacher-remaining-content'

const root = process.argv[2]
if (!root) throw new Error('Pass the extracted private teacher_assessment_devkit directory.')
const manifestBytes = readFileSync(join(root, 'manifest.json'))
const hash = (v: Buffer) => createHash('sha256').update(v).digest('hex')
assert.equal(hash(manifestBytes), '7561ed4ccea5b8dfe01276bb07f8735663932a6b5125cd4ee7fd6755274879f0')
const manifest: { files: { path: string; sha256: string }[] } = JSON.parse(manifestBytes.toString())
function cases(name: string) {
  const file = 'fixtures/' + name + '_scoring_examples.json'
  const bytes = readFileSync(join(root, file))
  assert.equal(hash(bytes), manifest.files.find(f => f.path === file)?.sha256, file)
  const doc = JSON.parse(bytes.toString())
  return doc.cases ?? doc.fixtures
}

const verified: string[] = []
function checkFields(id: string, actual: Record<string, unknown>, expected: Record<string, unknown>) {
  for (const [key, value] of Object.entries(expected)) {
    if (typeof value === 'number') {
      const n = actual[key]
      assert.ok(typeof n === 'number' && Math.abs(n - value) <= 1e-9, id + '.' + key)
    } else assert.deepEqual(actual[key], value, id + '.' + key)
  }
  if (!verified.includes(id)) verified.push(id)
}
const digests: Record<string, string> = {}
type CompiledModule = ReturnType<typeof compileFixedChoiceModule>
function verifyFrozen(moduleId: string, compiled: CompiledModule) {
  const snapshot = freezeSituationalRuntimeAtAttemptStart({ instrumentKey: moduleId, instrumentVersion: '1.0.0', definition: compiled.definition })
  const parsed = parseFrozenSituationalRuntimeSnapshot(snapshot)
  assert.equal(parsed.compiledRuntimeHash, compiled.runtime.compiledRuntimeHash, moduleId)
  assert.equal(parsed.definitionHash, compiled.runtime.sourceDefinitionHash, moduleId)
  digests[moduleId] = parsed.compiledRuntimeHash
  return parsed
}
const rawItems = new Set<string>()
let fixedKeyChecks = 0
let ratingCases = 0
let developmentLessonPaths = 0, nativeDecisionPaths = 0, humanEvidenceItems = 0
let branchPaths = 0
let frameCount = 0
for (const scenario of ['A', 'B', 'C'] as const) {
  const bank = loadTeacherBank(root, scenario)
  assert.equal(bank.studyEnabled, false)
  for (const module of bank.fixedModules) {
    const compiled = compileFixedChoiceModule(module)
    verifyFrozen(module.moduleId, compiled)
    // Score each option through the registered native engine; expected values come from the pinned bank.
    for (let index = 0; index < 5; index++) {
      const responses = module.items.map(item => ({ sceneKey: item.itemId, channelKey: 'answer',
        responseValue: item.options[index]?.optionId ?? (item.binary ? 'DONT_KNOW' : 'UNABLE_TO_JUDGE') }))
      const entry = { sceneKey: module.moduleId + '-ENTRY', channelKey: 'instruction_confirm', responseValue: 'ACKNOWLEDGED' }
      const trajectory = deriveAuthoritativeSituationalTrajectory(compiled.definition, [entry, ...responses])
      assert.ok(trajectory.reachedTerminal)
      const scoring = projectReachableSituationDefinitionForScoring(compiled.definition, trajectory)
      const result = scoreSituationalModel(scoring, responses)
      assert.equal(result.metrics.length, module.items.length)
      for (const item of module.items) {
        assert.equal(result.metrics.find(m => m.key === item.itemId)?.value, item.options[index]?.score ?? (item.binary ? 0 : null), item.itemId)
        fixedKeyChecks++
      }
    }
    for (const item of module.items) {
      const delivery = projectChoiceItem(item)
      assert.equal(delivery.options.length, 5)
      for (const opt of delivery.options) assert.deepEqual(Object.keys(opt).sort(), ['optionId', 'text'])
      assert.doesNotMatch(JSON.stringify(delivery), /"(?:key|score|rationale|feedback|rubric|anchorRationale|expertKey)":/)
    }
  }
  const source: { items: { itemId: string; stem: string; targetSeconds: number;
    stages?: { stageId: string; text?: string; prompt?: string }[] }[] } = JSON.parse(readFileSync(join(root, 'seeds', scenario + '_bank.json'), 'utf8'))
  for (const module of bank.evidenceModules) {
    const snapshot = verifyFrozen(module.moduleId, module)
    assert.equal(snapshot.compiledRuntime.runtimeCapabilities.aggregateEligible, false)
    assert.deepEqual(snapshot.compiledRuntime.metricDefinitions, {})
    const sequential = module.definition.flow.confirmationOrder === 'SEQUENTIAL'
    const events: SituationalResearchCapture['events'] = []
    for (const scene of module.definition.scenes) {
      const stage = sequential ? module.currentStage(events) : module.itemStage(scene.sceneKey)
      assert.ok(stage && stage.nodeKey === scene.sceneKey)
      assert.doesNotMatch(JSON.stringify(stage), /"(?:rubric|expertKey|anchorRationale|score|key|stages)":/)
      if (stage.stageId !== 'ENTRY') {
        const item = source.items.find(i => i.itemId === stage.itemId)
        assert.ok(item)
        assert.equal(stage.itemTargetSeconds, item.targetSeconds)
        assert.equal(stage.itemStem ?? stage.stem, item.stem)
        rawItems.add(item.itemId)
        if (item.stages) {
          const authored = item.stages.find(s => s.stageId === stage.stageId)
          assert.ok(authored)
          assert.equal(stage.stem, authored.text ?? authored.prompt)
          for (const other of item.stages.filter(s => s.stageId !== stage.stageId)) {
            const privateText = other.text ?? other.prompt
            if (privateText && privateText !== stage.stem) assert.ok(!JSON.stringify(stage).includes(JSON.stringify(privateText)), stage.nodeKey)
          }
        }
      }
      if (sequential) {
        const base = { nodeKey: scene.sceneKey, historyIdentity: '0'.repeat(64) }
        events.push({ ...base, type: 'NODE_EXPOSED', relativeTimeMs: events.length })
        for (const field of stage.responseFields) if (field.type === 'CHOICE' && field.required) events.push({
          ...base, type: 'RESPONSE_FIRST_COMMITTED', channelKey: field.fieldId, responseValue: 'ACKNOWLEDGED',
          responseRevision: 1, relativeTimeMs: events.length,
        })
        events.push({ ...base, type: 'NODE_CONFIRMED', relativeTimeMs: events.length })
      }
    }
    if (sequential) assert.equal(module.currentStage(events), null)
  }
  for (const storyboard of bank.storyboards) {
    const slot = { studyId: 's', subjectUserId: 'owner', attemptId: 'a', attemptEpoch: 1, moduleId: 'B-OBS' as const,
      compiledRuntimeHash: bank.evidenceModules.find(m => m.moduleId === 'B-OBS')!.runtime.compiledRuntimeHash, itemId: storyboard.itemId }
    const { subjectUserId, ...request } = slot
    assert.ok(storyboard.stimulus.altText.trim())
    assert.doesNotMatch(JSON.stringify(storyboard), /"(?:rubric|score|rationale|feedback|key)":/)
    for (const frame of storyboard.stimulus.frames) {
      assert.equal(hash(readFileSync(join(root, frame.asset))), manifest.files.find(f => f.path === frame.asset)?.sha256, frame.asset)
      const delivered = bank.storyboardAssets!.readFrame(subjectUserId, slot, request, frame.frameId)
      assert.equal(delivered.sha256, hash(delivered.data))
      assert.throws(() => bank.storyboardAssets!.readFrame('other', slot, request, frame.frameId))
      assert.throws(() => bank.storyboardAssets!.readFrame(subjectUserId, slot, { ...request, attemptEpoch: 2 }, frame.frameId))
      frameCount++
    }
  }
  for (const item of bank.dynamicCases) {
    type History = Parameters<typeof projectDynamicCase>[1]
    function walk(history: History) {
      const state = projectDynamicCase(item, history)
      assert.doesNotMatch(JSON.stringify(state), /"(?:score|rounds|actions|nextNodeId|roundScores)":/)
      if (!state.current) { branchPaths++; return }
      const node = item.stimulus.rounds[history.length]
      assert.equal(state.current.commonEvidence, node.commonEvidence)
      const stop = [...history, { nodeId: node.nodeId, status: 'STOPPED' as const }]
      assert.equal(projectDynamicCase(item, stop).current, null)
      assert.ok(scoreDynamicCase(item, stop).roundScores.slice(history.length).every(v => v === null))
      for (const action of node.actions) {
        const next: History = [...history, { nodeId: node.nodeId, status: 'ANSWERED', optionId: action.optionId }]
        assert.equal(projectDynamicCase(item, next).consequence, action.consequence)
        walk(next)
      }
      const skip: History = [...history, { nodeId: node.nodeId, status: 'SKIPPED' }]
      assert.equal(projectDynamicCase(item, skip).consequence, null)
      walk(skip)
    }
    walk([])
  }
  const samples = cases(scenario)
  ratingCases+=checkTeacherRatings(scenario,samples,source.items,checkFields)
  humanEvidenceItems += verifySupplementary(bank, scenario, source, JSON.parse(readFileSync(join(root, 'seeds/shared_practice.json'), 'utf8')))
  if (bank.dynamicModule) {
    verifyFrozen(bank.dynamicModule.moduleId, bank.dynamicModule)
    nativeDecisionPaths = verifyNativeDecisions(bank, samples)
  }
  if (bank.newTeacherLearning) {
    verifyFrozen(bank.newTeacherLearning.moduleId, bank.newTeacherLearning)
    checkNewTeacherLearning(bank.newTeacherLearning, source, samples, checkFields)
  }
  for (const lesson of bank.developmentLessons) verifyFrozen(lesson.caseId,lesson.native)
  if (scenario === 'C') developmentLessonPaths = checkDevelopmentLearning(bank.developmentLessons, source, samples.find((s: { fixtureId: string }) => s.fixtureId === 'C-FX-22'), checkFields)
  if (scenario === 'B') {
    for (const id of ['B-FX-16', 'B-FX-17']) {
      const fixture = samples.find((f: { fixtureId: string }) => f.fixtureId === id)
      const task = bank.dynamicCases.find(c => c.itemId === fixture.raw.itemId)!
      const rounds = fixture.raw.rounds.filter((r: { status: string }) => r.status !== 'NOT_REACHED')
      const facts = scoreDynamicCase(task, rounds)
      checkFields(id, facts, { roundScores: fixture.expected.roundScores })
      if (fixture.expected.terminalNodeId) checkFields(id, facts, { terminalNodeId: fixture.expected.terminalNodeId })
    }
  }
  const confidenceExamples = scenario === 'A' ? [19] : scenario === 'B' ? [12,13,14,15] : [3,4,5]
  for (const number of confidenceExamples) {
    const id = scenario + '-FX-' + String(number).padStart(2,'0')
    const sample = samples.find((s: { caseId?: string; fixtureId?: string }) => (s.caseId ?? s.fixtureId)?.startsWith(id))!
    const input = sample.input ?? sample.raw
    const rawPairs = scenario === 'B' ? input.pairs : scenario === 'C'
      ? input.confidence.map((confidence: number, i: number) => ({ confidence, y: input.correct[i] }))
      : [...input.correctConfidence.map((confidence: number) => ({ confidence, y: 1 })),
          ...input.incorrectConfidence.map((confidence: number) => ({ confidence, y: 0 }))]
    const result = confidenceFacts(rawPairs.map((p: { confidence: number; y: number }) => ({ probability: p.confidence / 100, outcome: p.y })))
    const visible = { ...result, errorCount: result.incorrectCount, meanConfidence: result.confidenceMean,
      participantBrier: result.brierDisplayable ? result.brier : null, participantBias: result.brierDisplayable ? result.signedBias : null,
      biasDisplayable: result.brierDisplayable, confidenceSummaryVisible: result.brierDisplayable, discriminationEligible: result.discriminationDisplayable }
    checkFields(id, visible, Object.fromEntries(Object.entries(sample.expected).filter(([k]) => Object.hasOwn(visible,k))))
  }
  // Explicit list of this tranche's facts. Report prose, downstream cards and APIs have separate acceptance.
  const checks: Record<string, Record<string, string[]>> = {
    A: { '01': [], '02': [], '04': ['earned', 'validMax', 'validCount', 'assignedCount', 'percent', 'displayable'], '11': ['earned', 'validMax', 'brier', 'calibrationDisplayable'], '18': ['earned', 'validMax', 'validCount'] },
    B: {
      '01': ['assignedCount', 'validCount', 'earned', 'validMax', 'observedPercent', 'coverage'],
      '02': ['assignedCount', 'validCount', 'earned', 'validMax', 'observedPercent', 'coverage'],
      '03': ['assignedCount', 'validCount', 'earned', 'validMax', 'observedPercent', 'reason'],
      '04': ['assignedCount', 'validCount', 'earned', 'validMax', 'observedPercent', 'dontKnowCount', 'technicalInvalidCount'],
      '05': ['assignedCount', 'validCount', 'earned', 'validMax', 'observedPercent', 'dontKnowMissingCount'],
    },
    C: {
      '01': ['validCount', 'earned', 'validMaximum', 'observedPercent', 'completionPercent', 'reportable'],
      '06': ['validCount', 'itemScores', 'internalEarned', 'internalMaximum', 'displayPercent', 'summaryReportable'],
      '26': ['binaryEarned', 'binaryValidMaximum', 'binaryPercent', 'confidencePairedCount', 'brier', 'signedBias', 'discriminationEligible', 'sjtItemScores', 'sjtSummary'],
      '27': ['validCount', 'earned', 'validMaximum', 'observedPercent', 'displayPercent', 'reportable', 'reason'],
      '28': ['itemScores', 'validCount', 'validMaximum', 'sjtSummary'],
      '30': ['validCount', 'earned', 'confidencePairedCount', 'displayPercent'],
    },
  }
  for (const [number, fieldNames] of Object.entries(checks[scenario])) {
    const prefix = scenario + '-FX-' + number
    const sample = samples.find((v: { caseId?: string; fixtureId?: string }) => (v.caseId ?? v.fixtureId)?.split('-').slice(0, 3).join('-') === prefix)
    assert.ok(sample, prefix)
    const input = sample.input ?? sample.raw, expected = sample.expected
    const rows = input.responses ?? input.answers ?? [input]
    const module = bank.fixedModules.find(m => m.items.some(i => i.itemId === rows[0].itemId))!
    const responses: SituationalRawSubmissionPayloadV1['responses'] = [{ sceneKey: module.moduleId + '-ENTRY', channelKey: 'instruction_confirm', responseValue: 'ACKNOWLEDGED' }]
    const reasons: NonNullable<SituationalRawSubmissionPayloadV1['researchCapture']>['unansweredReasons'] = []
    for (const row of rows) {
      const item = module.items.find(i => i.itemId === row.itemId)!
      const add = (channelKey: string, responseValue: string) => responses.push({ sceneKey: row.itemId, channelKey, responseValue })
      if (row.status === 'ANSWERED') add('answer', row.optionId ?? row.selectedOptionId)
      else if (row.status === 'DONT_KNOW' || row.reason === 'UNCERTAIN') add('answer', item.binary ? 'DONT_KNOW' : 'UNABLE_TO_JUDGE')
      else if (row.status === 'SKIPPED' || row.status === 'TECHNICAL_INVALID') reasons.push({
        nodeKey: row.itemId, channelKey: 'answer', reason: row.status === 'SKIPPED' ? 'PARTICIPANT_SKIPPED' : 'TECHNICAL_FAILURE' })
      else assert.equal(row.status, 'NOT_REACHED')
      if (row.confidence != null) add('confidence', 'c' + row.confidence)
    }
    const facts = factsFromNativeChoices(module, { schemaVersion: 1, attemptEpoch: 1, responses,
      researchCapture: { captureVersion: 'situational-capture-v1', definitionHash: '0'.repeat(64), assignmentIdentity: '0'.repeat(64),
        events: [], unansweredReasons: reasons } })
    const group = facts.groups.find(g => g.kind === (rows.every((r: { itemId: string }) => module.items.find(i => i.itemId === r.itemId)?.binary === false) ? 'SJT_PARTIAL' : 'OBJECTIVE_BINARY'))!
    if (expected.reasoning) checkFields(prefix, group, expected.reasoning)
    if (expected.calibration) checkFields(prefix, { ...facts.confidence, outcomeClasses: Number(facts.confidence.correctCount > 0) + Number(facts.confidence.incorrectCount > 0) }, expected.calibration)
    // Scenario fixtures distinguish internal ratios from percentages allowed on an individual report.
    const partial = facts.groups.find(g => g.kind === 'SJT_PARTIAL')
    const partialScores = facts.results.filter(r => r.maximum === 3 && rows.some((row: { itemId: string }) => row.itemId === r.itemId)).map(r => r.score)
    const fields = { ...group, brier: facts.confidence.brier, signedBias: facts.confidence.signedBias, confidencePairedCount: facts.confidence.pairedCount,
      calibrationDisplayable: facts.confidence.brierDisplayable, discriminationEligible: facts.confidence.discriminationDisplayable,
      observedPercent: scenario === 'B' ? group.displayPercent : group.percent, completionPercent: (group.coverage ?? 0) * 100,
      validMaximum: group.validMax, internalEarned: group.earned, internalMaximum: group.validMax,
      binaryEarned: group.earned, binaryValidMaximum: group.validMax, binaryPercent: group.percent,
      reportable: group.displayable, summaryReportable: group.displayable, sjtSummary: partial?.displayPercent,
      dontKnowCount: facts.results.filter(r => r.status === 'DONT_KNOW').length,
      technicalInvalidCount: facts.results.filter(r => r.status === 'TECHNICAL_INVALID').length,
      dontKnowMissingCount: facts.results.filter(r => r.status === 'DONT_KNOW' && r.score === null).length, itemScores: partialScores, sjtItemScores: partialScores }
    const selected = Object.fromEntries(fieldNames.map(key => {
      assert.ok(Object.hasOwn(expected, key), prefix + '.' + key)
      return [key, expected[key]]
    }))
    if (fieldNames.length) checkFields(prefix, fields, selected)
    assert.ok(verified.includes(prefix), 'No assertion for ' + prefix)
  }
}
ratingCases+=checkTeacherRatings('common',cases('common'),[],checkFields)
assert.equal(ratingCases,20)
for (const test of cases('common')) {
  if (test.operation === 'aggregate') {
    const observations = test.input.observations as [number | null, 1 | 3][]
    assert.equal(observations.length, test.input.assignedCount)
    checkFields(test.id, aggregateGroup(observations.map(([score]) => score), observations[0][1]), test.expected)
  } else if (test.operation === 'confidence') {
    checkFields(test.id, confidenceFacts(test.input.pairs.map(([probability, outcome]: [number, number]) => ({ probability, outcome }))), test.expected)
  }
}
assert.equal(developmentLessonPaths, 8)
assert.equal(Object.keys(digests).length, 19)
assert.equal(humanEvidenceItems, 10)
assert.equal(nativeDecisionPaths, 312)
for (const id of evidenceModuleIds) assert.ok(digests[id], id)
assert.equal(rawItems.size, 31)
assert.equal(fixedKeyChecks, 600)
assert.equal(branchPaths, 128)
assert.equal(frameCount, 24)
console.log(JSON.stringify({ compiledRuntimeHashes: digests, ratingCases, humanEvidenceItems, nativeDecisionPaths, developmentLessonPaths, nativeChoiceScoresChecked: fixedKeyChecks, rawEvidenceItems: rawItems.size, checkedFixtureIds: verified, completeDynamicPaths: branchPaths, storyboardFrames: frameCount }, null, 2))
