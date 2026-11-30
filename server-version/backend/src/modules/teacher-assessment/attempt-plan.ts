import { z } from 'zod'
import { cohortPlanSchema, longitudinalPolicy } from './wave-plan'
import { classifyTeacherWave, teacherWaveWindow, type TeacherWave } from './wave-window'
import { StudyCommandError } from './study-service'

const sha = z.string().regex(/^[0-9a-f]{64}$/)
const text = z.string().min(1)
const binding = z.object({moduleId:text,kind:z.enum(['PARTICIPANT_RUNTIME','HUMAN_EVIDENCE']),requiredForCore:z.boolean(),
  instrumentKey:text.nullable(),instrumentVersion:text.nullable(),definitionHash:sha.nullable(),compiledRuntimeHash:sha.nullable()})
// Whitelist the public identity fields. Item/branch lists remain server-side even before the first instruction.
export const attemptManifest = z.object({manifestId:z.uuid(),scenario:z.enum(['A','B','C']),bankId:text,contentVersion:text,
  teacherScoringVersion:text,reportVersion:text,sourceCommit:text,bankHash:sha,wavePlanRef:text,feedbackPolicy:text,
  audiencePolicyHash:sha,optionalScaleBindingIds:z.array(text),moduleBindings:z.array(binding)})
export type AttemptManifest = z.infer<typeof attemptManifest>
const wave = z.enum(['T0','T1','T2','T3'])
const form = z.enum(['A','B','C','D'])
const cPlan = z.object({wavePlan:z.object({cohortPlan:cohortPlanSchema,rules:z.object({scenario:z.literal('C'),
  rules:longitudinalPolicy,waves:z.array(z.array(z.object({wave,requiredOnline:z.array(text),humanEvidence:z.array(text)})).length(4)).length(4)})})})
const cAssignment = z.object({groupIndex:z.number().int().min(0).max(3),formsByWave:z.record(wave,form),cohortCode:text,
  learningCondition:z.object({order:z.array(text).length(2)})})
export const startInput = z.object({wave:z.enum(['SINGLE','T0','T1','T2','T3']),resume:z.literal(true)}).strict()
const invalid = (code:string,message:string):never => {throw new StudyCommandError(409,code,message)}

export function singleVisitPlan(manifest:AttemptManifest,ordinal:number) {
  const second=ordinal % 2 === 0
  const order=manifest.scenario === 'A'
    ? [...(second ? ['A-SJT','A-REASONING'] : ['A-REASONING','A-SJT']),'A-LEARNING','A-REFLECTION']
    : ['B-OBS',...(second ? ['B-SJT','B-GPK','B-EVID'] : ['B-EVID','B-GPK','B-SJT']),'B-DYN','B-CREATE','B-EXP']
  const selected=manifest.moduleBindings.map(m => m.moduleId)
  return {moduleOrder:[...order.filter(id=>selected.includes(id)),...selected.filter(id=>!order.includes(id))],
    orderCondition:manifest.scenario+'-ORDER'+(second ? 2 : 1),formId:null,formSequenceRow:null,
    windowSnapshot:{stateAtStart:'NOT_APPLICABLE' as const}}
}

export function longitudinalVisitPlan(manifest:AttemptManifest,terms:unknown,rawAssignment:unknown,requested:TeacherWave,
  at:string,firstExposureAt:string|null) {
  const assignment=cAssignment.safeParse(rawAssignment)
  const plan=cPlan.safeParse(terms)
  if (!assignment.success || !plan.success) return invalid('ALLOCATION_UNAVAILABLE','缺少原分派或培训安排，请联系研究负责人')
  const allocation=assignment.data, frozen=plan.data.wavePlan
  const schedule=frozen.cohortPlan.find(cohort=>cohort.cohortCode===allocation.cohortCode)
  if (!schedule) return invalid('COHORT_PLAN_REQUIRED','分配不属于发布时批准的培训队列')
  const row=frozen.rules.waves[allocation.groupIndex].find(entry=>entry.wave===requested)
  const formId=allocation.formsByWave[requested]
  const selected=new Set(manifest.moduleBindings.map(b=>b.moduleId))
  if (!row || !row.requiredOnline.includes('C-FORM-'+formId) || row.requiredOnline.some(id=>!selected.has(id)))
    return invalid('ALLOCATION_UNAVAILABLE','分配与冻结模块不一致')
  const window=teacherWaveWindow(frozen.rules.rules,schedule,requested)
  if (!window) return invalid('WAVE_ANCHOR_PENDING','尚未登记本波次需要的实际培训时间')
  const condition=classifyTeacherWave(window,at,firstExposureAt)
  const lessons=requested==='T1' || requested==='T2' ? allocation.learningCondition.order.filter(id=>selected.has(id)) : []
  return {moduleOrder:[...row.requiredOnline,...lessons,...row.humanEvidence.filter(id=>selected.has(id))],
    orderCondition:null,formId,formSequenceRow:allocation.groupIndex,
    windowSnapshot:{...window,stateAtStart:condition.status,firstExposureAt,cohortCode:schedule.cohortCode}}
}

export function participantManifest(manifest:AttemptManifest,moduleOrder:string[]) {
  const byId=new Map(manifest.moduleBindings.map(binding=>[binding.moduleId,binding]))
  return {...manifest,moduleBindings:moduleOrder.map(id=>{
    const row=byId.get(id)
    if (!row) return invalid('MANIFEST_CONFLICT','已开始的模块与发布清单不一致')
    return {...row,itemIds:[] as string[]}
  })}
}

export function initialModuleStates(manifest:ReturnType<typeof participantManifest>) {
  return manifest.moduleBindings.map(({moduleId,kind})=>({moduleId,kind,
    state:kind==='HUMAN_EVIDENCE'?'HUMAN_PENDING' as const:'NOT_REACHED' as const,
    nativeAttemptId:null,launchContextToken:null,expiresAt:null}))
}
