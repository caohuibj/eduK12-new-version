import assert from 'node:assert/strict'
import { freezeSituationalRuntimeAtAttemptStart } from '../src/modules/assessment-runtime/situational-runtime-snapshot'
import { prepareSituationalFinalSubmission } from '../src/modules/situational/situational-final-submit.service'
import type { DevelopmentRecord } from '../src/modules/teacher-assessment/development-native'
import { z } from 'zod'
import type { loadTeacherBank } from '../src/modules/teacher-assessment/release.manifest'
import { restudyFacts, type DevelopmentLessonReceipt } from '../src/modules/teacher-assessment/learning-c'
import { learningCapture } from './teacher-learning-capture'

type Bank = ReturnType<typeof loadTeacherBank>
type Check = (id: string, actual: Record<string, unknown>, expected: Record<string, unknown>) => void
const text = z.string()
const choice = z.object({ itemId: text, options: z.array(z.object({optionId: text, score: z.number()})) })
const phases = ['baseline', 'near', 'far'] as const

export function checkNewTeacherLearning(learning: NonNullable<Bank['newTeacherLearning']>, source: unknown,
  examples: { caseId: string; input: any; expected: any }[], check: Check) {
  const sourceBank = z.object({ items: z.array(z.unknown()), dynamicCases: z.array(z.object({ caseId: text, feedbackText: text })),
    learningMaterials: z.array(z.object({ caseId: text, text })) }).parse(source)
  const byId = new Map(sourceBank.items.flatMap(i => { const p = choice.safeParse(i); return p.success ? [[p.data.itemId, p.data] as const] : [] }))
  for (const n of ['08', '13']) {
    const f = examples.find(c => c.caseId.startsWith('A-FX-' + n + '-'))!
    const indices = { baseline: 0, near: 0, far: 0 }
    const raw = learningCapture(learning, f.caseId, (stage, field) => {
      if (stage.stageId === 'ENTRY') return 'ACKNOWLEDGED'
      if (stage.stageId === 'MATERIAL') {
        assert.equal(stage.stimulus, sourceBank.learningMaterials.find(c => c.caseId === stage.itemId)!.text)
        return n === '13' && stage.itemId === f.input.caseId ? { reason: 'TECHNICAL_FAILURE' } : 'READ'
      }
      if (stage.stageId === 'STANDARD_FEEDBACK') {
        assert.equal(stage.stimulus, sourceBank.dynamicCases.find(c => c.caseId === stage.itemId)!.feedbackText)
        return 'READ'
      }
      if (stage.stageId === 'revision') return { reason: 'PARTICIPANT_SKIPPED' }
      const phase = phases.find(p => p === stage.stageId)!
      const value = f.input[phase]?.[indices[phase]++]
      if (value === undefined) return { reason: 'PARTICIPANT_SKIPPED' }
      return byId.get(field.fieldId)!.options.find(o => o.score === value)!.optionId
    })
    const facts = learning.factsFromFinal({ id: f.caseId, attemptEpoch: 1 }, raw)
    assert.equal(facts.items.length, 18)
    if (n === '08') {
      for (const phase of phases) check(f.caseId, facts[phase], f.expected[phase])
      check(f.caseId, { researchOnlyRawDeltaNearMinusBaseline: facts.researchOnly.rawDeltaNearMinusBaseline },
        { researchOnlyRawDeltaNearMinusBaseline: f.expected.researchOnlyRawDeltaNearMinusBaseline })
      assert.ok(facts.caseEvidence.every(c => c.learningInterpretationAllowed))
    } else {
      const one = facts.caseEvidence.find(c => c.caseId === f.input.caseId)!
      assert.equal(one.materialStatus, 'TECHNICAL_INVALID')
      check(f.caseId, one.near, f.expected.nearRaw)
      check(f.caseId, one.far, f.expected.farRaw)
      check(f.caseId, { flag: one.flags[0], learningInterpretationAllowed: one.learningInterpretationAllowed },
        { flag: f.expected.flag, learningInterpretationAllowed: f.expected.learningInterpretationAllowed })
    }
  }
}

export function checkDevelopmentLearning(lessons: Bank['developmentLessons'], source: any, sample: any, check: Check) {
  assert.equal(lessons.length, 2)
  const verifiedCards = new Set<string>()
  let courses = 0
  for (const lesson of lessons) {
    const m = source.modules.find((m: { moduleId: string }) => m.moduleId === lesson.caseId).materials
    const items = source.items.filter((i: { moduleId: string }) => i.moduleId === lesson.caseId)
    for (const wave of ['T1', 'T2'] as const) for (const condition of ['SELF', 'ASSIGNED'] as const) {
      const t1 = { caseId: lesson.caseId, condition, wave: 'T1' as const, enrollmentId: 'test-enrollment', contentHash: lesson.contentHash,
        attemptId: 'first-attempt', attemptEpoch: 1 }
      const assignment = wave === 'T1' ? t1 : { ...t1, wave, attemptId: 'followup-attempt', t1Start: { ...t1, startedAt: '2026-02-01T10:00:00Z' } }
      const history: DevelopmentLessonReceipt[] = []
      const records: DevelopmentRecord[] = []
      const observed: string[] = [], examples: string[] = [], reviewed: number[] = [], material: string[] = []
      let step
      while ((step = lesson.currentStage(assignment, history)) !== null) {
        assert.ok(history.length < 24)
        assert.doesNotMatch(JSON.stringify(step), /"(?:rubric|key|score|rationale|exemplar)":/)
        if (step.kind === 'TASK') {
          const item = items.find((i: { itemId: string }) => i.itemId === step.task.itemId)
          for (const k of ['stem','stimulus','targetSeconds','maxCharacters','recommendedCharacters'] as const) assert.equal(step.task[k], item[k])
          observed.push(step.task.itemId)
        } else if (step.kind === 'MATERIAL') {
          assert.deepEqual(step.current, m.cards[material.length])
          assert.deepEqual(step.revisitable, m.cards.slice(0, material.length))
          material.push(step.current.cardId)
        } else if (step.kind === 'STANDARD_FEEDBACK') assert.equal(step.text, m.standardFeedback)
        else if (step.kind === 'EXEMPLARS') {
          for (const x of step.examples) { const item = items.find((i: { itemId: string }) => i.itemId === x.itemId)
            assert.equal(x.text, item.feedback.exemplar); examples.push(x.itemId) }
        } else if (step.kind === 'RESTUDY_CARD') {
          const i = Number(step.card.cardId.slice(1)) - 1
          assert.equal(step.card.text, m.restudyCards[i][2])
          assert.equal(step.plannedSeconds, 60 * (condition === 'SELF' ? sample.input.allocation : m.allocation.assignedAllocation)[i])
          verifiedCards.add(lesson.caseId + '-' + step.card.cardId)
          reviewed.push(i)
        }
        for (const item of items.filter((i: { stage: string }) => ['FAR', 'DELAYED'].includes(i.stage))) {
          assert.ok(!JSON.stringify(step).includes(JSON.stringify(item.feedback.exemplar)))
        }
        if (step.kind === 'RESTUDY_PLAN' && condition === 'SELF') {
          const alternate: DevelopmentLessonReceipt[] = [...history, { stepId: step.stepId, action: 'CONFIRM_PLAN', allocation: [0,2,0,2,0,0] }]
          for (const i of [1,3]) {
            const next = lesson.currentStage(assignment, alternate)
            assert.ok(next?.kind === 'RESTUDY_CARD')
            assert.deepEqual(next.card, { cardId: m.restudyCards[i][0], title: m.restudyCards[i][1], text: m.restudyCards[i][2] })
            assert.equal(next.plannedSeconds, 120)
            verifiedCards.add(lesson.caseId + '-' + next.card.cardId)
            alternate.push({ stepId: next.stepId, action: 'CONFIRMED' })
          }
        }
        const receipt:DevelopmentLessonReceipt = step.kind === 'RESTUDY_PLAN' ? { stepId: step.stepId, action: 'CONFIRM_PLAN',
          ...(condition === 'SELF' ? { allocation: sample.input.allocation } : {}) } : { stepId: step.stepId, action: 'CONFIRMED' }
        const at=new Date(Date.UTC(2026,2,1,0,0,history.length+1)).toISOString()
        records.push({receipt,presentedAt:at,confirmedAt:at,...(step.kind==='TASK'?{text:'synthetic work'}:{})})
        history.push(receipt)
      }
      const snapshot=freezeSituationalRuntimeAtAttemptStart({instrumentKey:lesson.caseId,instrumentVersion:'1.0.0',definition:lesson.native.definition})
      const session={teacherAttemptId:assignment.attemptId,childId:assignment.attemptId+'-child',epoch:1,definitionHash:snapshot.definitionHash,acknowledgedAt:'2026-03-01T00:00:00Z'}
      const final=lesson.native.capture(assignment,session,records)
      const row={id:session.childId,teacherAttemptId:session.teacherAttemptId,teacherModuleId:lesson.caseId,status:'IN_PROGRESS',deliveryMode:'FINAL_ONLY',attemptEpoch:1,
        definitionHash:snapshot.definitionHash,compiledRuntimeHash:snapshot.compiledRuntimeHash,instrumentVersion:'1.0.0',scoringVersion:snapshot.scoringVersion,startedAt:new Date(session.acknowledgedAt)}
      const normalized=prepareSituationalFinalSubmission({attemptId:row.id,submissionId:'teacher-lesson-fixture',attemptEpoch:1,definitionHash:row.definitionHash,
        responses:final.responses,researchCapture:final.capture},{row,snapshot} as Parameters<typeof prepareSituationalFinalSubmission>[1])
      assert.deepEqual(normalized.responses.filter(r=>r.channelKey==='text').map(r=>r.sceneKey).sort(),[...observed].sort())
      const reviewExposures=final.capture.events.filter(e=>e.type==='NODE_EXPOSED' && e.nodeKey.includes('-RESTUDY-R')).map(e=>e.nodeKey)
      assert.deepEqual(reviewExposures,reviewed.map(i=>lesson.caseId+'-RESTUDY-R'+(i+1)))
      assert.deepEqual(observed, wave === 'T1' ? m.itemIds.slice(0,6) : m.itemIds.slice(6))
      assert.deepEqual(examples, wave === 'T1' ? m.itemIds.slice(0,4) : [])
      assert.equal(material.length, wave === 'T1' ? 3 : 0)
      assert.deepEqual(reviewed, wave === 'T2' ? [] : (condition === 'SELF' ? sample.input.allocation : m.allocation.assignedAllocation)
        .flatMap((v: number, i: number) => v ? [i] : []))
      courses++
    }
  }
  assert.equal(verifiedCards.size, 12)
  check(sample.fixtureId, restudyFacts(sample.input.allocation, sample.input.activeVisibleMs), sample.expected)
  return courses
}
