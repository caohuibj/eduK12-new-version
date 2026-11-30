import { describe, it, expect } from 'vitest'
import { compileDynamicCase } from '../../modules/teacher-assessment/dynamic-case'
import { compileDynamicModule } from '../../modules/teacher-assessment/dynamic-native'
import { compileHumanMaterial } from '../../modules/teacher-assessment/human-material'
import { compilePractice } from '../../modules/teacher-assessment/practice'
import { freezeSituationalRuntimeAtAttemptStart } from '../../modules/assessment-runtime/situational-runtime-snapshot'
import { prepareSituationalFinalSubmission } from '../../modules/situational/situational-final-submit.service'
import { learningCapture } from '../../../scripts/teacher-learning-capture'

const bankHash = '0'.repeat(64)
const anchors = { '0': 'none', '1': 'limited', '2': 'some', '3': 'complete' }
const rubric = Array.from({length:4}, (_, n) => ({ dimensionId: 'd'+n, title: 'rating'+n, maxScore:3, anchors }))
const observation = { type: 'OBSERVATION_RUBRIC', moduleId: 'C-PRACTICE', stem: 'self observation', stimulus: 'synthetic', targetSeconds: 20,
  fields: ['context','rating'], opportunityStatuses: ['OBSERVABLE','NOT_OBSERVABLE','INSUFFICIENT_EVIDENCE'], rubric }
const slot = { studyId: 'project', teacherAttemptId: 'attempt', attemptEpoch: 2, subjectId: 'pseudonym', subjectUserId: 'teacher-user',
  observationUnitId: '015d1182-a150-4ac7-9c5e-e4e92f440201' }

describe('human evidence materials', () => {
  it('separates self, explicitly authorized coach and independent observer despite matching project membership', () => {
    for (const label of ['SELF','MENTOR','OBSERVER']) {
      const m = compileHumanMaterial({ ...observation, itemId: 'C-PRACTICE-' + label }, bankHash)
      const target = { ...slot, itemId: m.itemId, sourceType: m.sourceType, contentHash: m.contentHash }
      const grant = { ...target, actorId: label === 'SELF' ? 'teacher-user' : 'external', role: label === 'SELF' ? 'PARTICIPANT' as const : 'OBSERVATION_AUTHOR' as const,
        ...(label === 'MENTOR' ? { coachGrantId: 'separate-share' } : {}) }
      expect(m.project(grant.actorId, target, grant)).toMatchObject({ rubric: expect.any(Array) })
      expect(() => m.project('unassigned', target, grant)).toThrow()
      expect(() => m.project(grant.actorId, { ...target, attemptEpoch: 1 }, grant)).toThrow()
      expect(() => m.project(grant.actorId, { ...target, studyId: 'other' }, grant)).toThrow()
      expect(() => m.project(grant.actorId, { ...target, observationUnitId: '115d1182-a150-4ac7-9c5e-e4e92f440201' }, grant)).toThrow()
      if (label === 'MENTOR') expect(() => m.project('external', target, { ...grant, coachGrantId: undefined })).toThrow()
      if (label === 'OBSERVER') expect(() => m.project('teacher-user', target, { ...grant, actorId: 'teacher-user' })).toThrow()
    }
  })
  it('gives the interviewer prompts and the assigned rater anchors in distinct projections', () => {
    const m = compileHumanMaterial({ type:'INTERVIEW', moduleId:'A-INTERVIEW', itemId:'A-I01', stem:'question', stimulus:'prompt', targetSeconds:300,
      standardProbes:['one','two','three'], interviewerNote:'host note', evidenceChecklist:['check'], maxScore:9,
      rubric:rubric.slice(0,3).map(d=>({dimensionId:d.dimensionId,label:d.title,anchors})) }, bankHash)
    const target = { ...slot, itemId:m.itemId, sourceType:m.sourceType, contentHash:m.contentHash }
    const grant = { ...target, actorId:'staff', role:'INTERVIEW_HOST' as const }
    expect(m.project('staff',target,grant)).toHaveProperty('standardProbes')
    expect(m.project('staff',target,grant)).not.toHaveProperty('rubric')
    expect(m.project('staff',target,{...grant,role:'RATER'})).not.toHaveProperty('interviewerNote')
    expect(()=>m.project('teacher-user',target,{...grant,role:'PARTICIPANT',actorId:'teacher-user'})).toThrow()
  })
})

const seeds = { schemaVersion:'1', scorePolicy:'EXCLUDE_ALL_PRACTICE_FROM_MAIN', items:[
  {practiceId:'single',type:'SINGLE_CHOICE',stem:'one',options:[{optionId:'a',text:'alpha'},{optionId:'b',text:'beta'}],key:'a',feedback:'done'},
  {practiceId:'conf',type:'CONFIDENCE',stem:'confidence',options:[25,50,75,95],feedback:'done'},
  {practiceId:'text',type:'FREE_TEXT',stem:'write',maxLength:12,feedback:'done'},
  {practiceId:'frames',type:'STORYBOARD',stem:'read',frames:[{frameId:'a',text:'a'},{frameId:'b',text:'b'}],feedback:'done'},
  {practiceId:'staged',type:'STAGED_CONFIRMATION',stem:'begin',feedback:'complete',stages:[{stageId:'INITIAL',prompt:'draft',maxLength:20},
    {stageId:'FEEDBACK',text:'after draft'}, {stageId:'REVISION',prompt:'revise',maxLength:20}]},
] }
it('releases practice feedback after confirmation, preserves A precedence and prevents old epoch replay', () => {
  const local=['SINGLE_CHOICE','SJT_SINGLE'].map((type,n)=>({itemId:'local'+n, type,stem:'synthetic',feedback:'fixed',
    ...(n===0?{confidenceValues:[25,50,75,95]}:{}),options:['a','b','c','d'].map(optionId=>({optionId,text:optionId,score:0}))}))
  const p=compilePractice('A',seeds,local,bankHash), s={attemptId:'id',attemptEpoch:1,formalStarted:false}
  expect(p.nextPractice(['SJT_SINGLE'],s,[])).toEqual({kind:'SINGLE_CHOICE',practiceId:'local0'})
  expect(()=>p.currentPage('SJT_SINGLE',s,[])).toThrow('Prior practice')
  expect(()=>p.confirmCompletion('SINGLE_CHOICE',s,new Array<string>(3))).toThrow('Invalid practice history')
  const completed:string[]=[]
  for (const kind of ['SINGLE_CHOICE','SJT_SINGLE'] as const) {
    const history:string[]=[]
    let current
    while ((current=p.currentPage(kind,s,history,completed))) history.push(current.pageId)
    completed.push(p.confirmCompletion(kind,s,history,completed))
  }
  expect(()=>p.currentPage('SJT_SINGLE',{...s,attemptEpoch:2},[],completed)).toThrow('Prior practice')
  const start=p.currentPage('STAGED_CONFIRMATION',s,[],completed)!, draft=p.currentPage('STAGED_CONFIRMATION',s,[start.pageId],completed)!
  expect(JSON.stringify([start,draft])).not.toContain('after draft')
  expect(p.currentPage('STAGED_CONFIRMATION',s,[start.pageId,draft.pageId],completed)?.page).toEqual({kind:'INSTRUCTION',text:'after draft'})
  expect(()=>p.currentPage('STAGED_CONFIRMATION',{...s,attemptEpoch:2},[start.pageId])).toThrow()
  expect(()=>p.currentPage('SINGLE_CHOICE',{...s,formalStarted:true},[])).toThrow()
  expect(p.currentPage('SINGLE_CHOICE',s,[])!.page).not.toHaveProperty('key')
})

function dynamic(id: string) {
  const rounds = [1,2,3].map(n=>({ nodeId:id+'-R'+n, round:n, title:'round'+n, prompt:'pick'+n, commonEvidence:'evidence'+n,
    maxScore:3,allowSkip:true,allowStopCase:true,skipNextNodeId:n===3?id+'-END':id+'-R'+(n+1),
    actions:['A','B'].map((optionId, i)=>({optionId,text:'option '+optionId,score:3*i,consequence:id+'-'+n+'-'+optionId+' outcome',nextNodeId:n===3?id+'-END':id+'-R'+(n+1)})) }))
  return compileDynamicCase({ itemId:id,moduleId:'B-DYN',type:'DYNAMIC_THREE_ROUND',title:id,stem:'task',targetSeconds:240,
    stimulus:{entryNodeId:rounds[0].nodeId,terminalNodeId:id+'-END',rounds} })
}
it('binds a B consequence to the sealed action and accepts the reached path at native FINAL', () => {
  const inputs=[dynamic('case1'),dynamic('case2')]
  const m=compileDynamicModule({moduleId:'B-DYN',title:'synthetic'},inputs,bankHash)
  const rowId='dynamic-attempt',snapshot=freezeSituationalRuntimeAtAttemptStart({instrumentKey:m.moduleId,instrumentVersion:'1.0.0',definition:m.definition})
  const raw=learningCapture(m,rowId,(s,f)=>s.stageId==='ENTRY'?'ACKNOWLEDGED':f.fieldId==='continue'?'CONTINUE':
    s.itemId==='case2'?'STOPPED':s.stageId==='R1'?'B':s.stageId==='R2'?'DONT_KNOW':'SKIPPED')
  const events=raw.researchCapture.events, at=events.findIndex(e=>e.type==='NODE_CONFIRMED'&&e.nodeKey==='case1-R1')
  expect(m.currentStage(events.slice(0,at))?.stageId).toBe('R1')
  expect(m.currentStage(events.slice(0,at+1))?.stem).toBe('case1-1-B outcome')
  expect(()=>m.currentStage([...events.slice(0,at+1),events[at]])).toThrow()
  const replay=events.filter((_,i)=>i!==at)
  const row={id:rowId,status:'IN_PROGRESS',deliveryMode:'FINAL_ONLY',attemptEpoch:1,definitionHash:snapshot.definitionHash,
    compiledRuntimeHash:snapshot.compiledRuntimeHash,instrumentVersion:'1.0.0',scoringVersion:snapshot.scoringVersion,startedAt:new Date()}
  const runtime={row,snapshot} as Parameters<typeof prepareSituationalFinalSubmission>[1]
  const body={attemptId:rowId,submissionId:'synthetic-b-decisions-final',attemptEpoch:1,definitionHash:snapshot.definitionHash,responses:raw.responses,researchCapture:raw.researchCapture}
  expect(prepareSituationalFinalSubmission(body,runtime).responses).toEqual(raw.responses)
  expect(()=>prepareSituationalFinalSubmission({...body,researchCapture:{...body.researchCapture,events:replay}},runtime)).toThrow()
  inputs[0].stimulus.rounds[0].actions[1].score=0
  expect(Object.isFrozen(m.definition.flow.nodes[1])).toBe(true)
  const results=m.factsFromFinal({id:rowId,attemptEpoch:1},raw)
  expect(results[0]).toMatchObject({roundScores:[3,null,null],validRounds:1,earned:3,validMax:3})
  expect(results[1]).toMatchObject({roundScores:[null,null,null],stoppedAt:'case2-R1',earned:null})
  expect(()=>m.factsFromFinal({id:rowId,attemptEpoch:2},raw)).toThrow('epoch')
  expect(JSON.stringify(snapshot.runnerDefinition)).not.toMatch(/outcome|evidence1/)
})
