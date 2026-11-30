import assert from 'node:assert/strict'
import type { loadTeacherBank, TeacherScenario } from '../src/modules/teacher-assessment/release.manifest'
import type { PracticeInteraction } from '../src/modules/teacher-assessment/practice'
import { learningCapture } from './teacher-learning-capture'

type Bank = ReturnType<typeof loadTeacherBank>
const kinds: PracticeInteraction[] = ['SINGLE_CHOICE', 'CONFIDENCE', 'SJT_SINGLE', 'FREE_TEXT', 'STORYBOARD', 'STAGED_CONFIRMATION']

export function verifySupplementary(bank: Bank, scenario: TeacherScenario, source: any, shared: any) {
  assert.equal(new Set(bank.bindings.flatMap(b => b.itemIds)).size, bank.itemCount)
  assert.equal(bank.bindings.filter(b => b.kind === 'HUMAN_EVIDENCE').length, scenario === 'A' ? 2 : scenario === 'C' ? 1 : 0)
  const session = { attemptId: 'offline-test', attemptEpoch: 1, formalStarted: false }
  const covered = new Set<string>()
  const completed: string[] = []
  let selected
  while ((selected = bank.practice.nextPractice(kinds, session, completed))) {
    const interaction = selected.kind
    assert.ok(!covered.has(selected.practiceId))
    covered.add(selected.practiceId)
    const history: string[] = [], pages = []
    let output
    while ((output = bank.practice.currentPage(interaction, session, history, completed))) {
      assert.ok(history.length < 8)
      assert.doesNotMatch(JSON.stringify(output), /"(?:key|score|anchors|rubric|anchorRationale|correct)":/)
      pages.push(output.page); history.push(output.pageId)
    }
    assert.equal(pages.at(-1)?.kind,'FEEDBACK')
    const original = shared.items.find((i: any) => i.practiceId === selected.practiceId) ?? source.practiceItems?.find((i: any) => i.itemId === selected.practiceId)
    if (original) {
      assert.equal('stem' in pages[0] ? pages[0].stem : pages[0].text, original.stem)
      assert.deepEqual(pages.at(-1), { kind: 'FEEDBACK', text: original.feedback })
      if (original.stages) assert.equal(pages[2].text, original.stages[1].text)
    }
    completed.push(bank.practice.confirmCompletion(interaction, session, history, completed))
  }
  assert.equal(covered.size, 5)
  const materials = bank.humanMaterials
  assert.equal(materials.length, scenario === 'A' ? 7 : scenario === 'C' ? 3 : 0)
  for (const m of materials) {
    const item = source.items.find((i: any) => i.itemId === m.itemId)
    const slot = { studyId: 's', teacherAttemptId: 't', attemptEpoch: 1, subjectId: 'subject', subjectUserId: 'participant', contentHash: m.contentHash,
      itemId: m.itemId, observationUnitId: '015d1182-a150-4ac7-9c5e-e4e92f440201', sourceType: m.sourceType }
    const self = m.sourceType === 'PRACTICE_SELF', actorId = self ? 'participant' : 'staff'
    const grant = { ...slot, actorId, role: self ? 'PARTICIPANT' as const : scenario === 'A' ? 'INTERVIEW_HOST' as const : 'OBSERVATION_AUTHOR' as const,
      ...(m.sourceType === 'PRACTICE_MENTOR' ? { coachGrantId: 'authorized-coach' } : {}) }
    const data = m.project(actorId, slot, grant)
    assert.equal(data.stem, item.stem)
    assert.equal(data.stimulus, item.stimulus)
    assert.doesNotMatch(JSON.stringify(data), /"(?:subjectId|actorId|score|key|rationale|schoolName)":/)
    if ('standardProbes' in data) assert.deepEqual(data.standardProbes,item.standardProbes)
    if ('learnerScript' in data) assert.deepEqual(data.learnerScript,item.learnerScript)
    if ('opportunityStatuses' in data) assert.deepEqual(data.opportunityStatuses,item.opportunityStatuses)
    if (!self) assert.throws(() => m.project('participant', slot, grant))
    if (scenario === 'A' || m.sourceType === 'PRACTICE_OBSERVER') {
      const rating = m.project('rater', slot, { ...slot, actorId: 'rater', role: 'RATER' })
      assert.ok('rubric' in rating)
      assert.deepEqual(rating.rubric.map(d => d.anchors), item.rubric.map((d: any) => d.anchors))
    }
  }
  return materials.length
}

export function verifyNativeDecisions(bank: Bank, fixtures: any[]) {
  const module = bank.dynamicModule!
  let paths = 0
  for (const item of bank.dynamicCases) {
    const run = (path: string[]) => {
      const attempt = { id: 'native-acceptance', attemptEpoch: 1 }
      const after: string[] = []
      const capture = learningCapture(module, attempt.id, (stage, field) => {
        assert.doesNotMatch(JSON.stringify(stage), /"(?:key|score|rubric|rounds|consequence|nextNodeId)":/)
        if (stage.stageId === 'ENTRY') return 'ACKNOWLEDGED'
        if (field.fieldId === 'continue') { after.push(stage.stem); return 'CONTINUE' }
        if (stage.itemId !== item.itemId) return 'STOPPED'
        const index = item.stimulus.rounds.findIndex(r => r.nodeId === stage.nodeKey)
        assert.equal(stage.stimulus, item.stimulus.rounds[index].commonEvidence)
        assert.equal(stage.stem, item.stimulus.rounds[index].prompt)
        return path[index]
      })
      const result = module.factsFromFinal(attempt, capture).find(f => f.itemId === item.itemId)!
      const selected = item.stimulus.rounds.map((r, i) => r.actions.find(a => a.optionId === path[i]))
      assert.deepEqual(after, selected.flatMap(a => a ? [a.consequence] : []))
      assert.deepEqual(result.roundScores, selected.map(a => a?.score ?? null))
      return result
    }
    function walk(path: string[]) {
      if (path.length === 3 || path.at(-1) === 'STOPPED') { run(path); paths++; return }
      const r = item.stimulus.rounds[path.length]
      for (const action of [...r.actions.map(a => a.optionId), 'SKIPPED', 'DONT_KNOW', 'STOPPED']) walk([...path, action])
    }
    walk([])
    for (const fixture of fixtures.filter(f => ['B-FX-16','B-FX-17'].includes(f.fixtureId) && f.raw.itemId === item.itemId)) {
      const path = fixture.raw.rounds.map((r: any) => r.status === 'NOT_REACHED' ? 'STOPPED' : r.optionId)
      const actual = run(path)
      for (const field of ['earned','validRounds','assignedRounds','roundScores','terminalNodeId','validMax','targetMax'] as const) {
        if (Object.hasOwn(fixture.expected, field)) assert.deepEqual(actual[field], fixture.expected[field])
      }
      if (Object.hasOwn(fixture.expected,'observedMax')) assert.equal(actual.validMax,fixture.expected.observedMax)
    }
  }
  return paths
}
