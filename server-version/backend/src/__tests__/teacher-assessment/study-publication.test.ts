import { describe, expect, it } from 'vitest'
import { previewStudyPublication, studyCreateSchema } from '../../modules/teacher-assessment/study-publication'
import { attemptManifest, longitudinalVisitPlan, singleVisitPlan } from '../../modules/teacher-assessment/attempt-plan'
import { allocateTeacherGroup } from '../../modules/teacher-assessment/cohort-allocation'
import { classifyTeacherWave, teacherWaveWindow } from '../../modules/teacher-assessment/wave-window'
import { cohortPlanSchema } from '../../modules/teacher-assessment/wave-plan'
import { authority, catalog, cohortCatalog, cohortDraft, digest, draft, schedule } from './publication-fixture'

describe('teacher study publication contract',() => {
  it('binds C cohort dates to the approved manifest and rejects duplicate or reversed schedules',() => {
    const preview = (cohortPlan?:typeof schedule[]) =>
      previewStudyPublication(cohortDraft,cohortCatalog,{...authority,cohortPlan})
    expect(preview().blockingErrors.map(x => x.code)).toContain('COHORT_PLAN_REQUIRED')
    expect(preview([schedule]).blockingErrors).toEqual([])
    expect(preview([schedule]).manifestHash).not.toBe(preview([{...schedule,plannedEnd:'2030-01-03T00:00:00Z'}]).manifestHash)
    for (const rows of [[schedule,schedule],[{...schedule,plannedEnd:'2029-12-01T00:00:00Z'}],[{...schedule,actualEnd:schedule.plannedEnd}],
      [{...schedule,plannedStart:'2030-01-01T00:00:00.123456Z',plannedEnd:'2030-01-01T00:00:00.123455Z'}]])
      expect(cohortPlanSchema.safeParse(rows).success).toBe(false)
  })
  it('preserves the two prescribed orders for A and B regardless of bank insertion order',()=>{
    const frozen=attemptManifest.parse(previewStudyPublication(draft,catalog,authority).frozenManifestPreview)
    for (const [scenario,order1,order2] of [
      ['A',['A-REASONING','A-SJT','A-LEARNING','A-REFLECTION'],['A-SJT','A-REASONING','A-LEARNING','A-REFLECTION']],
      ['B',['B-OBS','B-EVID','B-GPK','B-SJT'],['B-OBS','B-SJT','B-GPK','B-EVID']],
    ] as const) {
      const manifest={...frozen,scenario,moduleBindings:[...order2].reverse().map(moduleId=>({...frozen.moduleBindings[0],moduleId}))}
      expect(singleVisitPlan(manifest,1).moduleOrder).toEqual(order1)
      expect(singleVisitPlan(manifest,2).moduleOrder).toEqual(order2)
    }
  })
  it('keeps both optional learning cases outside the T1 and T2 core visits',()=>{
    const approved={...schedule,actualStart:schedule.plannedStart,actualEnd:schedule.plannedEnd}
    const plan=cohortCatalog.wavePlan
    if (plan.scenario!=='C') throw new Error('Expected C wave plan')
    const frozen=attemptManifest.parse(previewStudyPublication(cohortDraft,cohortCatalog,{...authority,cohortPlan:[approved]}).frozenManifestPreview)
    const lessons=['C-L01','C-L02'].map(moduleId=>({...frozen.moduleBindings[0],moduleId}))
    const manifest={...frozen,moduleBindings:[...frozen.moduleBindings,...lessons]}
    const assignment={cohortCode:schedule.cohortCode,groupIndex:0,formsByWave:{T0:'A',T1:'B',T2:'C',T3:'D'},learningCondition:plan.rules.learningConditions.G0}
    const terms={wavePlan:{rules:plan,cohortPlan:[approved]}}
    for (const wave of ['T1','T2'] as const) {
      const row=plan.waves[0].find(w=>w.wave===wave)!
      expect(longitudinalVisitPlan(manifest,terms,assignment,wave,approved.plannedEnd,null).moduleOrder).toEqual([...row.requiredOnline,...row.humanEvidence])
    }
  })
  it('compares exact UTC edges and requires independent exposure evidence at the T0 boundary',()=>{
    const plan=cohortCatalog.wavePlan
    if (plan.scenario!=='C') throw new Error('Expected C test plan')
    const start='2030-01-01T00:00:00.123456Z'
    const window=teacherWaveWindow(plan.rules,{...schedule,actualStart:start},'T0')!
    expect(window.windowStart).toBe('2029-12-30T00:00:00.123456Z')
    expect(classifyTeacherWave(window,'2029-12-30T00:00:00.123455Z',null).status).toBe('EARLY')
    expect(classifyTeacherWave(window,'2029-12-30T00:00:00.123457Z',null).status).toBe('IN_WINDOW')
    expect(classifyTeacherWave(window,start,null)).toEqual({status:'IN_WINDOW',plannedWindowAnalysisEligible:false})
    expect(classifyTeacherWave(window,start,'2030-01-01T00:00:00.123457Z').plannedWindowAnalysisEligible).toBe(true)
    expect(classifyTeacherWave(window,start,start).status).toBe('EXPOSED_LATE_BASELINE')
    expect(classifyTeacherWave(window,'2030-01-01T00:00:00.123457Z',null).status).toBe('LATE')
  })
  it('breaks ties among only the least populated groups with the first HMAC byte',() => {
    const secret=Buffer.from(Array.from({length:32},(_,n) => n))
    const draw=(counts:number[]) => allocateTeacherGroup(counts,secret,'6555ba15-6236-4f88-8eee-dca82c859e04')
    expect(draw([0,0,0,0])).toEqual({groupIndex:2,seedDigest:'321391dc71eeb1cf7aec2b7400352eff1e02162900e25224dce5b02fbe223928'})
    expect(draw([3,0,0,0]).groupIndex).toBe(3)
    expect(draw([0,2,2,2]).groupIndex).toBe(0)
  })
  it('requires a new publication approval when only the practice content changes',()=>{
    const current=previewStudyPublication(draft,catalog,authority)
    const changed=previewStudyPublication(draft,{...catalog,practiceHash:'b'.repeat(64)},authority)
    expect(changed.frozenManifestPreview.wavePlanRef).not.toBe(current.frozenManifestPreview.wavePlanRef)
    expect(changed.manifestHash).not.toBe(current.manifestHash)
  })
  it('rejects unknown authoring fields, duplicate modules and invalid IANA zones',() => {
    for (const change of [{score:0},{ownerId:'other'},{selectedModules:['same','same']},{timezone:'test/not-a-zone'},{retentionDays:366}])
      expect(studyCreateSchema.safeParse({...draft,...change}).success).toBe(false)
  })
  it('orders modules by frozen bank membership and separates evidence from native core',() => {
    const preview = previewStudyPublication(draft,catalog,authority)
    expect(preview.blockingErrors).toEqual([])
    expect(preview.frozenManifestPreview.moduleBindings.map(m => [m.moduleId,m.requiredForCore,m.instrumentKey]))
      .toEqual([['test-core',true,'test-core'],['test-human',false,null]])
    expect(previewStudyPublication({...draft,selectedModules:[...draft.selectedModules].reverse()},catalog,authority).manifestHash).toBe(preview.manifestHash)
    expect(Object.isFrozen(preview.frozenManifestPreview.moduleBindings[0].itemIds)).toBe(true)
    for (const change of [{retentionDays:31},{mode:'DEVELOPMENT'},{timezone:'UTC'}])
      expect(previewStudyPublication({...draft,...change},catalog,authority).manifestHash).not.toBe(preview.manifestHash)
  })
  it('reports missing required modules, unknown slots and unregistered participant runtimes',() => {
    const result = previewStudyPublication({...draft,selectedModules:['unknown','test-unavailable']},catalog,authority)
    expect(result.blockingErrors.map(e => e.code)).toEqual(['REQUIRED_MODULE_MISSING','UNKNOWN_MODULE','NATIVE_RUNTIME_UNAVAILABLE'])
  })
  it('requires exact source and one matching organization receipt for each optional scale',() => {
    const binding = {instrumentKey:'test-scale',instrumentVersion:'1',scoringVersion:'2',sourceSha256:digest,CReleaseId:'C1',PReleaseId:'P1',
      RReleaseId:'R1',publicationCapabilityId:'cap1',organizationGrantId:'grant1',commercialNature:'NON_COMMERCIAL',
      purpose:draft.purpose,audience:'PARTICIPANT',allowedEntry:'SURVEY'}
    const receipt = {binding,bindingId:'binding1',organizationId:authority.organizationId,effectivePolicyHash:digest}
    const calculate = (bindings:typeof binding[], receipts:typeof receipt[]) =>
      previewStudyPublication({...draft,optionalScaleBindings:bindings},catalog,{...authority,scaleReceipts:receipts})
    expect(calculate([binding],[receipt]).frozenManifestPreview.optionalScaleBindingIds).toEqual(['binding1'])
    for (const proofs of [[],[receipt,receipt],[{...receipt,organizationId:'other'}],[{...receipt,binding:{...binding,RReleaseId:'R2'}}]])
      expect(calculate([binding],proofs).blockingErrors[0].code).toBe('SCALE_BINDING_UNAVAILABLE')
    expect(calculate([{...binding,sourceSha256:'c'.repeat(64)}],[receipt]).blockingErrors[0].code).toBe('SOURCE_VERSION_MISMATCH')
    expect(calculate([binding,binding],[receipt]).blockingErrors[0].code).toBe('DUPLICATE_BINDING')
  })
})
