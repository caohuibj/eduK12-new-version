import { describe, expect, it } from 'vitest'
import { compileNewTeacherLearning } from '../../modules/teacher-assessment/learning-a'
import { compileDevelopmentLesson, restudyFacts, type DevelopmentLessonReceipt } from '../../modules/teacher-assessment/learning-c'
import { freezeSituationalRuntimeAtAttemptStart } from '../../modules/assessment-runtime/situational-runtime-snapshot'
import { prepareSituationalFinalSubmission } from '../../modules/situational/situational-final-submit.service'
import type { DevelopmentRecord } from '../../modules/teacher-assessment/development-native'
import type { DevelopmentLessonAssignment } from '../../modules/teacher-assessment/learning-c'
import { learningCapture } from '../../../scripts/teacher-learning-capture'

const bankHash = '0'.repeat(64)
function newTeacher() {
  const items: unknown[] = []
  const dynamicCases = ['A-L1', 'A-L2'].map(caseId => {
    const materialId = caseId + '-material', feedbackText = 'common-message-' + caseId
    const group = (stage: string) => {
      const itemIds = [1, 2, 3].map(n => caseId + '-' + stage + '-' + n)
      for (const itemId of itemIds) items.push({ moduleId: 'A-LEARNING', itemId, caseId, stage, type: 'SINGLE_CHOICE',
        construct: 'demo', stem: 'prompt-' + itemId, stimulus: stage, targetSeconds: 30, maxScore: 1, key: 'a',
        options: ['a','b','c','d'].map(optionId => ({ optionId, text: 'option-' + optionId, score: Number(optionId === 'a') })) })
      return { kind: 'ITEMS', stepId: caseId + '-' + stage, itemIds }
    }
    const open = caseId + '-open'
    items.push({ moduleId: 'A-LEARNING', itemId: open, caseId, stage: 'revision', type: 'OPEN_TEXT', stem: 'revise',
      stimulus: 'work', maxCharacters: 12, minCharacters: 0, textLimitUnit: 'UTF16_CODE_UNITS', targetSeconds: 20 })
    return { caseId, title: caseId, materialId, baselineStimulus: 'baseline', nearStimulus: 'near', farStimulus: 'far', feedbackText,
      canReturnToCommittedStep: false, withinStepBackAllowed: true, feedbackMustBeIdenticalForAllResponses: true,
      sequence: [group('baseline'), { kind: 'MATERIAL', stepId: materialId, materialId, ackLabel: 'read lesson' }, group('near'),
        { kind: 'STANDARD_FEEDBACK', stepId: caseId + '-msg', text: feedbackText, targetSeconds: 60, ackLabel: 'read feedback' },
        group('far'), { kind: 'ITEMS', stepId: caseId + '-revision', itemIds: [open] }] }
  })
  const learningMaterials = dynamicCases.map(c => ({ materialId: c.materialId, caseId: c.caseId, title: 'material', text: 'private-' + c.caseId, targetSeconds: 80 }))
  return compileNewTeacherLearning({ dynamicCases, learningMaterials }, { moduleId: 'A-LEARNING', title: 'course', items }, bankHash)
}

function development() {
  const caseId = 'C-L01'
  const items = ['BASELINE', 'NEAR', 'FAR', 'DELAYED'].flatMap(stage => [1, 2].map(n => {
    const itemId = caseId + '-' + stage + '-0' + n
    return { itemId, moduleId: caseId, stage, type: 'CONSTRUCTED_RESPONSE', stem: itemId, stimulus: 'stim-' + itemId,
      recommendedCharacters: 'short text', targetSeconds: 30, maxCharacters: 80, rubric: 'private-rubric', feedback: { exemplar: 'example-' + itemId } }
  }))
  const itemIds = items.map(i => i.itemId)
  const materials = { caseId, instructions: 'begin', itemIds, standardFeedback: 'public-at-feedback',
    cards: [1,2,3].map(n => ({ cardId: caseId + '-M' + n, title: 'card' + n, text: 'study-' + n })),
    restudyCards: [1,2,3,4,5,6].map(n => ['R' + n, 'topic-' + n, 'review-' + n]),
    allocation: { tokenCount: 4, tokenSeconds: 60, perCardMaximumTokens: 2, cardCount: 6, assignedAllocation: [1,0,1,0,1,1] } }
  return compileDevelopmentLesson({ moduleId: caseId, title: 'lesson', itemIds, materials }, items, bankHash)
}
const selfSlot = { caseId: 'C-L01', wave: 'T1', condition: 'SELF', enrollmentId: 'synthetic-e', attemptId: 'synthetic-t1', attemptEpoch: 1 } as const

describe('new teacher learning through native stage confirmations', () => {
  it('locks a whole three-item phase, distinguishes unknown, technical failure and explicit skip, and excludes drafts', () => {
    const m = newTeacher(), attempt = 'test-attempt'
    const raw = learningCapture(m, attempt, (stage, field) => {
      if (stage.stageId === 'ENTRY') return 'ACKNOWLEDGED'
      if (stage.stageId === 'MATERIAL') return 'SKIPPED'
      if (stage.stageId === 'STANDARD_FEEDBACK') return 'READ'
      if (stage.stageId === 'revision') return 'revision 📚'
      if (stage.stageId === 'baseline' && stage.itemId === 'A-L1') {
        if (field.fieldId.endsWith('1')) return 'DONT_KNOW'
        return { reason: field.fieldId.endsWith('2') ? 'TECHNICAL_FAILURE' : 'PARTICIPANT_SKIPPED' }
      }
      return 'a'
    })
    const snapshot = freezeSituationalRuntimeAtAttemptStart({ instrumentKey: m.moduleId, instrumentVersion: '1.0.0', definition: m.definition })
    const row = { id: attempt, status: 'IN_PROGRESS', deliveryMode: 'FINAL_ONLY', attemptEpoch: 1, definitionHash: snapshot.definitionHash,
      compiledRuntimeHash: snapshot.compiledRuntimeHash, instrumentVersion: '1.0.0', scoringVersion: snapshot.scoringVersion, startedAt: new Date() }
    const runtime = { row, snapshot } as Parameters<typeof prepareSituationalFinalSubmission>[1]
    const prepared = prepareSituationalFinalSubmission({ attemptId: attempt, submissionId: 'learning-native-final-001', attemptEpoch: 1,
      definitionHash: snapshot.definitionHash, responses: raw.responses, researchCapture: raw.researchCapture }, runtime)
    const attemptRef = { id: attempt, attemptEpoch: 1 }
    const facts = m.factsFromFinal(attemptRef, { ...raw, responses: prepared.responses, researchCapture: prepared.researchCapture })
    expect(facts.baseline).toMatchObject({ validCount: 4, earned: 3, displayPercent: null })
    expect(facts.items.slice(0,3).map(i => [i.status, i.score])).toEqual([['DONT_KNOW',0],['TECHNICAL_INVALID',null],['SKIPPED',null]])
    expect(facts.caseEvidence.every(c => !c.learningInterpretationAllowed && c.materialViewed === false && c.feedbackViewed)).toBe(true)
    expect(facts.far).toMatchObject({ earned: 6, validMax: 6, displayPercent: 100 })
    expect(() => m.factsFromFinal({ ...attemptRef, id: 'different-attempt' }, raw)).toThrow()
    expect(() => m.factsFromFinal({ ...attemptRef, attemptEpoch: 2 }, raw)).toThrow('epoch')
    const incomplete = { ...raw.researchCapture, unansweredReasons: [] }
    expect(() => m.factsFromFinal(attemptRef, { ...raw, researchCapture: incomplete })).toThrow('unanswered reason')
    expect(() => prepareSituationalFinalSubmission({ attemptId: attempt, submissionId: 'learning-native-final-002', attemptEpoch: 1,
      definitionHash: snapshot.definitionHash, responses: raw.responses, researchCapture: incomplete }, runtime)).toThrow()

    const events = raw.researchCapture.events, beforeCommit = events.findIndex(e => e.nodeKey === 'A-L1-baseline' && e.type === 'NODE_CONFIRMED')
    expect(m.currentStage(events.slice(0,beforeCommit))?.responseFields).toHaveLength(3)
    expect(() => m.currentStage(events.slice(0,beforeCommit + 1))).toThrow('unanswered reason')
    expect(m.currentStage(events.slice(0,beforeCommit + 1), raw.researchCapture.unansweredReasons)?.stageId).toBe('MATERIAL')
    expect(JSON.stringify(m.currentStage(events.slice(0,beforeCommit)))).not.toMatch(/private-A-L1|common-message/)
    expect(JSON.stringify(snapshot.runnerDefinition)).not.toMatch(/common-message|private-A-L1|prompt-A-L1/)
    expect(() => m.currentStage([...events.slice(0,beforeCommit + 1), events[beforeCommit]], raw.researchCapture.unansweredReasons)).toThrow()
  })
})

describe('development learning delivery', () => {
  it('seals only the agreed review cards and the corresponding delayed tasks',()=>{
    const lesson=development(), t1={...selfSlot,contentHash:lesson.contentHash}
    const epochStart='2026-03-01T00:00:00Z'
    function make(assignment:DevelopmentLessonAssignment,skipPlan=false) {
      const records:DevelopmentRecord[]=[]
      const session={epoch:1,childId:'synthetic-child',teacherAttemptId:assignment.attemptId,
        definitionHash:lesson.native.runtime.sourceDefinitionHash,acknowledgedAt:epochStart}
      let step
      while ((step=lesson.currentStage(assignment,records.map(r=>r.receipt)))) {
        const at=(offset:number)=>new Date(Date.parse(epochStart)+1000*(1+records.length)+offset).toISOString()
        const skip=step.kind==='TASK' && step.task.itemId.endsWith('02')
        const action:DevelopmentLessonReceipt=step.kind==='RESTUDY_PLAN' ? skipPlan?{stepId:step.stepId,action:'SKIP_RESTUDY'}:
          {stepId:step.stepId,action:'CONFIRM_PLAN',...(step.condition==='SELF'?{allocation:[0,2,0,1,0,0],confirmUnused:true}:{})} :
          {stepId:step.stepId,action:skip?'SKIPPED':'CONFIRMED'}
        records.push({receipt:action,presentedAt:at(0),confirmedAt:at(40),...(skip?{skipReason:'participant chose to skip'}:{}),
          ...(step.kind==='TASK' && !skip?{text:'synthetic work'}:{}),
          ...(step.kind==='RESTUDY_CARD'?{observations:[{cardId:step.card.cardId,activeVisibleMs:20,hiddenMs:5,revisitCount:0}]}:{})})
      }
      const capture=(rows=records)=>lesson.native.capture(assignment,session,rows)
      return {capture,records,session}
    }
    const run=make(t1)
    const {capture,responses}=run.capture()
    const exposed=capture.events.filter(e=>e.type==='NODE_EXPOSED').map(e=>e.nodeKey)
    expect(exposed.filter(id=>id.includes('RESTUDY-R'))).toEqual(['C-L01-RESTUDY-R2','C-L01-RESTUDY-R4'])
    expect(exposed.some(id=>id.includes('DELAYED'))).toBe(false)
    expect(capture.unansweredReasons).toHaveLength(3)
    expect(responses.find(r=>r.channelKey==='allocation')?.responseValue).toBe('SELF_020100')
    expect(responses.filter(r=>r.channelKey==='telemetry')).toHaveLength(2)
    expect(()=>run.capture(run.records.slice(0,-1))).toThrow()
    expect(()=>lesson.native.capture(t1,{...run.session,teacherAttemptId:'other'},run.records)).toThrow()
    const invalid=(index:number,updates:Partial<DevelopmentRecord>)=>run.records.map((r,i)=>i===index?{...r,...updates}:r)
    expect(()=>run.capture(invalid(1,{text:' '}))).toThrow()
    expect(()=>run.capture(invalid(2,{text:'forged'}))).toThrow()
    const failure={stepId:run.records[1].receipt.stepId,action:'TECHNICAL_FAILURE' as const,eventRef:'1796d101-9f67-40f7-80ec-7341d2a78016'}
    const technical=run.capture(invalid(1,{receipt:failure,text:undefined}))
    expect(technical.capture.unansweredReasons).toContainEqual({nodeKey:'C-L01-BASELINE-01',channelKey:'text',reason:'TECHNICAL_FAILURE'})
    expect(technical.responses.find(r=>r.responseValue===failure.eventRef)?.channelKey).toBe('dispositionDetail')
    expect(()=>run.capture(invalid(1,{receipt:{...failure,eventRef:'unverified'},text:undefined}))).toThrow()
    expect(()=>run.capture(invalid(0,{presentedAt:'2027-01-01T00:00:00Z'}))).toThrow()
    const review=run.records.findIndex(r=>r.observations)
    expect(()=>run.capture(invalid(review,{observations:[{cardId:'R1',activeVisibleMs:1,hiddenMs:0,revisitCount:0}]}))).toThrow()
    expect(()=>run.capture(invalid(review,{observations:[{cardId:'R2',activeVisibleMs:41,hiddenMs:0,revisitCount:0}]}))).toThrow()
    const none=make({...t1,condition:'ASSIGNED'},true).capture()
    expect(none.responses.find(r=>r.channelKey==='allocation')?.responseValue).toBe('ASSIGNED_SKIP')
    expect(none.capture.events.some(e=>e.nodeKey.includes('RESTUDY-R'))).toBe(false)

    const t2={...t1,wave:'T2' as const,attemptId:'synthetic-second',t1Start:{...t1,startedAt:'2026-02-01T00:00:00Z'}}
    const delayed=make(t2).capture()
    expect(delayed.capture.events.filter(e=>e.type==='NODE_EXPOSED').map(e=>e.nodeKey)).toEqual(['C-L01-ENTRY','C-L01-DELAYED-01','C-L01-DELAYED-02'])
    expect(delayed.responses.some(r=>r.channelKey==='elapsedHours')).toBe(false)
    const timed=make({...t2,t1Start:{...t2.t1Start,endedAt:'2026-02-28T08:00:01+08:00'}})
    const later=timed.records.map((r,i)=>i===0?r:{...r,presentedAt:'2026-03-03T00:00:01Z',confirmedAt:'2026-03-03T00:00:02Z'})
    expect(timed.capture(later).responses.filter(r=>r.channelKey==='elapsedHours').map(r=>r.responseValue)).toEqual(['24','72'])
    expect(()=>make({...t2,t1Start:{...t2.t1Start,endedAt:'2026-03-01T08:00:00.000001+08:00'}}).capture()).toThrow()
    expect(()=>make({...t2,t1Start:{...t2.t1Start,endedAt:'2026-03-02T00:00:00Z'}}).capture()).toThrow()
  })

  it('unlocks only the scheduled exemplars, hides the course after study and keeps T2 separate', () => {
    const m = development(), self = { ...selfSlot, contentHash: m.contentHash }, history: DevelopmentLessonReceipt[] = []
    let step
    while ((step = m.currentStage(self, history)) && step.kind !== 'RESTUDY_PLAN') {
      const encoded = JSON.stringify(step)
      expect(encoded).not.toMatch(/private-rubric|example-C-L01-FAR|example-C-L01-DELAYED|review-[1-6]/)
      if (step.kind !== 'MATERIAL') expect(encoded).not.toContain('study-')
      if (step.kind !== 'EXEMPLARS') expect(encoded).not.toContain('example-')
      history.push({ stepId: step.stepId, action: 'CONFIRMED' })
    }
    expect(step?.kind).toBe('RESTUDY_PLAN')
    const stepId = step!.stepId
    const project = (event: DevelopmentLessonReceipt) => m.currentStage(self, [...history, event])
    expect(() => project({ stepId, action: 'CONFIRM_PLAN', allocation: [0,0,0,0,0,0] })).toThrow()
    expect(() => project({ stepId, action: 'SKIP_RESTUDY' })).toThrow()
    expect(project({ stepId, action: 'CONFIRM_PLAN', confirmUnused: true, allocation: [0,0,0,0,0,0] })).toMatchObject({ kind: 'TASK', task: { itemId: 'C-L01-FAR-01' } })
    expect(() => project({ stepId, action: 'CONFIRM_PLAN', allocation: [2,2,1,0,0,0] })).toThrow()
    expect(() => project({ stepId, action: 'CONFIRM_PLAN', allocation: [3,0,0,0,0,0] })).toThrow()
    const plan: DevelopmentLessonReceipt = { stepId, action: 'CONFIRM_PLAN', allocation: [0,2,0,2,0,0] }
    expect(project(plan)).toMatchObject({ kind: 'RESTUDY_CARD', plannedSeconds: 120, card: { cardId: 'R2' } })
    const next = m.currentStage(self, [...history, plan, { stepId: project(plan)!.stepId, action: 'SKIPPED' }])
    expect(next).toMatchObject({ card: { cardId: 'R4' }, plannedSeconds: 120 })
    expect(() => m.currentStage({ ...self, condition: 'ASSIGNED' }, history)).toThrow()
    expect(() => m.currentStage({ ...self, attemptEpoch: 2 }, history)).toThrow()
    expect(() => m.currentStage({ ...self, attemptId: 'other' }, history)).toThrow()
    expect(() => m.currentStage({ ...self, contentHash: 'e'.repeat(64) }, [])).toThrow()
    const t1Start = { ...self, startedAt: '2026-02-01T10:00:00Z' }
    const followup = { ...self, wave: 'T2' as const, attemptId: 'synthetic-t2', t1Start }
    expect(() => m.currentStage({ ...followup, t1Start: { ...t1Start, startedAt: '' } }, [])).toThrow()
    expect(() => m.currentStage(followup, history)).toThrow()
    expect(() => m.currentStage({ ...followup, t1Start: { ...t1Start, enrollmentId: 'other' } }, [])).toThrow()
    expect(() => m.currentStage({ ...followup, t1Start: { ...t1Start, condition: 'ASSIGNED' } }, [])).toThrow()
    expect(m.currentStage(followup, [])).toMatchObject({ kind: 'TASK', task: { itemId: 'C-L01-DELAYED-01' } })
  })
  it('locks the assigned allocation and keeps visible time descriptive', () => {
    const m = development(), assigned = { ...selfSlot, contentHash: m.contentHash, condition: 'ASSIGNED' as const }, history: DevelopmentLessonReceipt[] = []
    let step = m.currentStage(assigned, history)!
    while (step.kind !== 'RESTUDY_PLAN') { history.push({ stepId: step.stepId, action: 'CONFIRMED' }); step = m.currentStage(assigned, history)! }
    expect(step.assigned).toEqual([1,0,1,0,1,1])
    expect(() => m.currentStage(assigned, [...history, { stepId: step.stepId, action: 'CONFIRM_PLAN', allocation: step.assigned }])).toThrow()
    expect(m.currentStage(assigned, [...history, { stepId: step.stepId, action: 'SKIP_RESTUDY' }])).toMatchObject({ task: { itemId: 'C-L01-FAR-01' } })
    expect(restudyFacts([0,2,0,2,0,0],[0,200,0,3500,0,0])).toEqual({ allocatedTokens: 4, plannedSeconds: 240, loggedActiveSeconds: 3.7, speedScore: null, timeEfficiencyScore: null })
    expect(() => restudyFacts([0,2,0,2,0,0],[1,0,0,0,0,0])).toThrow()
  })
})
