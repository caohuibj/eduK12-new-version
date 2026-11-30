import assert from 'node:assert/strict'
import { z } from 'zod'
import { classifyTeacherWave, teacherWaveWindow } from '../src/modules/teacher-assessment/wave-window'
import { teacherGroupSchedule } from '../src/modules/teacher-assessment/cohort-allocation'
import { pinnedTeacherText } from '../src/modules/teacher-assessment/release.manifest'
import { loadPublicationCatalog, previewStudyPublication } from '../src/modules/teacher-assessment/study-publication'

const root = process.argv[2]
if (!root) throw new Error('Pass the extracted frozen teacher development kit directory')
for (const scenario of ['A','B','C'] as const) {
  const catalog = loadPublicationCatalog(root,scenario)
  const scope = {manifestId:'a5d336a8-0459-45d5-8de7-bf51e300d44c',organizationId:'synthetic',
    cohortPlan:[{cohortCode:'synthetic',plannedStart:'2030-03-01T00:00:00Z',plannedEnd:'2030-03-02T00:00:00Z',actualStart:null,actualEnd:null}],
    wavePlanRef:'synthetic-wave-plan',audiencePolicyHash:'a'.repeat(64),scaleReceipts:[]}
  const draft = {scenario,mode:'DEMO',purpose:'RESEARCH_AND_DEVELOPMENT',timezone:'Asia/Shanghai',
    consentVersion:'1.0.0',retentionDays:365,selectedModules:catalog.required,optionalScaleBindings:[]}
  const result = previewStudyPublication(draft,catalog,scope)
  assert.deepEqual(result.blockingErrors,[])
  assert.equal(catalog.external.length,6)
  if (catalog.wavePlan.scenario === 'C') {
    const cases = JSON.parse(pinnedTeacherText(root,'fixtures/C_scoring_examples.json','6bcd401903aedde828ba608e3f79acaad6a55eb5bbaace861f0431f98b6f0c8e')).cases
    const example = z.object({input:z.object({groupIndex:z.number().int().min(0).max(3)}),expected:z.record(z.string(),z.unknown())})
      .parse(cases.find((c:{fixtureId:string}) => c.fixtureId === 'C-FX-21'))
    const assignment = teacherGroupSchedule(catalog.wavePlan.rules,example.input.groupIndex)
    const {SELF,ASSIGNED,order:caseOrder} = assignment.learningCondition
    assert.deepEqual({...assignment.formsByWave,SELF,ASSIGNED,caseOrder},example.expected)
    for (const id of ['C-FX-13','C-FX-14','C-FX-25']) {
      const sample=z.object({input:z.object({wave:z.enum(['T0','T2']),completedAt:z.iso.datetime(),trainingCompletedAt:z.iso.datetime().optional(),
        trainingStartedAt:z.iso.datetime().optional(),trainingExposureAt:z.iso.datetime().optional()}),expected:z.record(z.string(),z.unknown())})
        .parse(cases.find((c:{fixtureId:string})=>c.fixtureId===id))
      const {input,expected}=sample
      const schedule={...scope.cohortPlan[0],actualStart:input.trainingStartedAt??input.trainingCompletedAt??null,actualEnd:input.trainingCompletedAt??null}
      const window=teacherWaveWindow(catalog.wavePlan.rules,schedule,input.wave)
      assert.ok(window)
      const outcome=classifyTeacherWave(window,input.completedAt,input.trainingExposureAt??null)
      assert.equal(outcome.status,expected.status??expected.baselineStatus)
      if (expected.windowStart) assert.equal(window.windowStart,expected.windowStart)
      if (expected.windowEnd) assert.equal(window.windowEnd,expected.windowEnd)
      if ('plannedWindowAnalysisEligible' in expected) assert.equal(outcome.plannedWindowAnalysisEligible,expected.plannedWindowAnalysisEligible)
      if ('baselineEligible' in expected) assert.equal(outcome.plannedWindowAnalysisEligible,expected.baselineEligible)
    }
    for (const group of catalog.wavePlan.waves) {
      assert.equal(new Set(group.map(w => w.requiredOnline[0])).size,4)
      for (const wave of group) {
        assert.equal(wave.requiredOnline.filter(id => id.startsWith('C-FORM-')).length,1)
        assert.ok(!wave.requiredOnline.includes('C-PRACTICE'))
      }
    }
    const extensions = previewStudyPublication({...draft,selectedModules:[...catalog.required,'C-L01','C-L02']},catalog,scope)
    assert.deepEqual(extensions.blockingErrors,[])
    assert.equal(extensions.frozenManifestPreview.moduleBindings.filter(m=>['C-L01','C-L02'].includes(m.moduleId) && m.definitionHash && m.compiledRuntimeHash).length,2)
  }
  for (const b of result.frozenManifestPreview.moduleBindings) {
    assert.equal(b.kind === 'PARTICIPANT_RUNTIME',b.compiledRuntimeHash !== null)
    assert.equal(b.kind === 'PARTICIPANT_RUNTIME',b.definitionHash !== null)
  }
  assert.deepEqual(result,previewStudyPublication({...draft,selectedModules:[...catalog.required].reverse()},catalog,scope))
  process.stdout.write(JSON.stringify({data:result,requestId:'synthetic-preflight'})+'\n')
}
