import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import { compiledTeacherModules } from './study-publication'
import type { SituationRuntimeDefinition } from '../situational/situation-runtime-definition'
import { loadTeacherBank, type FixedChoiceModule, type TeacherScenario } from './release.manifest'
import type { compilePractice, PracticeInteraction } from './practice'
import type { AttemptManifest } from './attempt-plan'
import { StudyCommandError } from './study-service'
import type { NativeSelfReport } from './self-report'
import type { DevelopmentLesson } from './development-draft'
import type { NativeWrittenWork } from './written-draft'
import type { NativeLearning } from './learning-draft'
import type { NativeDynamic } from './dynamic-draft'
import type { NativeStoryboard } from './storyboard-native'

type Practice = ReturnType<typeof compilePractice>
type Page = NonNullable<ReturnType<Practice['currentPage']>>
type Slot = {instrumentKey:string;instrumentVersion:string;definitionHash:string;compiledRuntimeHash:string;interactions:PracticeInteraction[];development?:DevelopmentLesson;dynamic?:NativeDynamic;learning?:NativeLearning;selfReport?:NativeSelfReport;written?:NativeWrittenWork;fixed?:{source:FixedChoiceModule;definition:SituationRuntimeDefinition};storyboard?:NativeStoryboard & {definition:SituationRuntimeDefinition}}
export type PracticeCatalog = {bankHash:string;bankId:string;scenario:TeacherScenario;practice:Practice;slots:ReadonlyMap<string,Slot>;humanMaterials?:ReturnType<typeof loadTeacherBank>['humanMaterials']}
const tasks:Record<string,PracticeInteraction[]> = {
  'A-LEARNING':['SINGLE_CHOICE','STAGED_CONFIRMATION','FREE_TEXT'],'A-REFLECTION':['SINGLE_CHOICE'],
  'B-OBS':['STORYBOARD','FREE_TEXT'],'B-CREATE':['STAGED_CONFIRMATION','FREE_TEXT'],'B-EXP':['FREE_TEXT'],'B-DYN':['SJT_SINGLE','STAGED_CONFIRMATION'],
  'C-L01':['STAGED_CONFIRMATION','FREE_TEXT'],'C-L02':['STAGED_CONFIRMATION','FREE_TEXT'],
  'C-RESOURCES':['SINGLE_CHOICE'],'C-REVISION':['STAGED_CONFIRMATION','FREE_TEXT'],
}
export function loadPracticeCatalog(root:string,scenario:TeacherScenario):PracticeCatalog {
  const bank=loadTeacherBank(root,scenario)
  const slots=new Map<string,Slot>()
  for (const {runtime,moduleId,definition} of compiledTeacherModules(bank)) {
    const fixed=bank.fixedModules.find(m=>m.moduleId===moduleId)
    const interactions=new Set<PracticeInteraction>(tasks[moduleId])
    if (fixed) for (const item of fixed.items) {
      interactions.add(item.binary?'SINGLE_CHOICE':'SJT_SINGLE')
      if (item.confidencePrompt) interactions.add('CONFIDENCE')
    }
    if (!interactions.size) throw new Error('Missing practice interaction types for '+moduleId)
    slots.set(moduleId,{instrumentKey:runtime.instrumentKey,instrumentVersion:runtime.instrumentVersion,
      definitionHash:runtime.sourceDefinitionHash,compiledRuntimeHash:runtime.compiledRuntimeHash,interactions:[...interactions],...(fixed?{fixed:{source:fixed,definition}}:{}),
      development:bank.developmentLessons.find(lesson=>lesson.caseId===moduleId),
      written:bank.writtenWorks.find(work=>work.moduleId===moduleId),
      selfReport:moduleId==='A-REFLECTION'?bank.reflectionModule??undefined:moduleId==='C-RESOURCES'?bank.resourceModule??undefined:undefined,
      ...(moduleId==='A-LEARNING' && bank.newTeacherLearning?{learning:bank.newTeacherLearning}:{}),
      ...(moduleId==='B-DYN' && bank.dynamicModule?{dynamic:bank.dynamicModule}:{}),
      ...(moduleId==='B-OBS' && bank.storyboardAssets?{storyboard:{boards:bank.storyboards,assets:bank.storyboardAssets,definition}}:{})})
  }
  return {scenario,bankHash:bank.bankHash,bankId:bank.bankId,practice:bank.practice,slots,humanMaterials:bank.humanMaterials}
}

// v1.0.0 projects activated before the manifest included the independent practice digest.
const originalPractices:Record<string,string> = {
  '9d39041617ddfff7d7027dfe7aa5bae242d7595c07f9eefbe369654010e9ce25':'c8d21645dafbd89896c59f2bd7412bab89f2d6ede665ce1e6517ec441d1d35c8',
  '3eaa3b407f41b6e901a277e32e487eefe04a8f568a0fe5ec1c09167bc32b8a02':'5d2542cf3b05b10528511a49cb75467b0cf32fd90df79504d8ae6dcd37224a00',
  '9c6f5e8d352cd33d7b937c8956d2f664f75d14567a8ccac2900cae251a1e9e4d':'f9365892b7310a679241d5c06d01416700affa678fa9b6cda18cbb1ae313c442',
}
export function verifyPracticeVersion(manifest:AttemptManifest,terms:unknown,actual:string) {
  const plan=z.object({wavePlan:z.record(z.string(),z.unknown())}).safeParse(terms)
  const wavePlan=plan.data?.wavePlan
  if (!wavePlan || 'sha256:'+canonicalHash(wavePlan)!==manifest.wavePlanRef ||
      (Object.prototype.hasOwnProperty.call(wavePlan,'practiceHash') ? wavePlan.practiceHash : originalPractices[manifest.bankHash])!==actual)
    throw new StudyCommandError(409,'PRACTICE_VERSION_CONFLICT','练习版本与原发布清单不一致')
}

const receipts=z.array(z.string().regex(/^[0-9a-f]{64}$/))
const kinds=z.enum(['SINGLE_CHOICE','SJT_SINGLE','CONFIDENCE','FREE_TEXT','STORYBOARD','STAGED_CONFIRMATION'])
const stateSchema=z.object({contentHash:z.string().regex(/^[0-9a-f]{64}$/),completed:receipts,everCompleted:receipts.optional(),
  confirmed:z.array(z.string().min(1)),activeKind:kinds.nullable().default(null),repeat:z.boolean().default(false)}).strict()
  .transform(state=>({...state,everCompleted:state.everCompleted??[...state.completed]}))
export type PracticeState=z.infer<typeof stateSchema>
export function savedPracticeState(saved:unknown,practice:Practice) {
  if (saved===null) return {contentHash:practice.contentHash,completed:[] as string[],confirmed:[] as string[],everCompleted:[] as string[],activeKind:null,repeat:false}
  const parsed=stateSchema.safeParse(saved)
  if (!parsed.success || parsed.data.contentHash!==practice.contentHash)
    throw new StudyCommandError(409,'PRACTICE_VERSION_CONFLICT','原练习进度与冻结版本不一致')
  return parsed.data
}

export function currentPractice(catalog:PracticeCatalog,manifest:AttemptManifest,moduleId:string,moduleOrder:string[],session:{attemptId:string;attemptEpoch:number;formalStarted:boolean},state:PracticeState,earlier:ReadonlySet<PracticeInteraction>) {
  const bindings=new Map(manifest.moduleBindings.map(b=>[b.moduleId,b]))
  if (catalog.bankId!==manifest.bankId || catalog.bankHash!==manifest.bankHash || catalog.scenario!==manifest.scenario)
    throw new StudyCommandError(409,'MANIFEST_CONFLICT','练习题库与已发布版本不一致')
  const verifiedSlot=(id:string)=>{
    const slot=catalog.slots.get(id),binding=bindings.get(id)
    if (!slot || !binding || binding.kind!=='PARTICIPANT_RUNTIME' || slot.definitionHash!==binding.definitionHash ||
        slot.compiledRuntimeHash!==binding.compiledRuntimeHash || slot.instrumentKey!==binding.instrumentKey || slot.instrumentVersion!==binding.instrumentVersion)
      throw new StudyCommandError(409,'MANIFEST_CONFLICT','模块与原发布版本不一致')
    return slot
  }
  const slot=verifiedSlot(moduleId)
  // A's exercises close when formal work starts. B includes both introductory exercises at the first visit.
  const interactions:PracticeInteraction[]=catalog.scenario==='A' ? moduleOrder.filter(id=>bindings.get(id)?.kind==='PARTICIPANT_RUNTIME')
    .flatMap(id=>verifiedSlot(id).interactions) : catalog.scenario==='B' ? ['SINGLE_CHOICE','FREE_TEXT',...slot.interactions] : slot.interactions
  const partial=state.confirmed.length ? state.activeKind??catalog.practice.nextPractice(interactions,session,state.completed)?.kind : null
  const needed=catalog.scenario==='C' && !state.repeat ? interactions.filter(kind=>kind===partial || !earlier.has(kind)) : interactions
  const next=catalog.practice.nextPractice(needed,session,state.completed)
  const page=next ? catalog.practice.currentPage(next.kind,session,state.confirmed,state.completed) : null
  if ((next && !page) || (!next && state.confirmed.length)) throw new StudyCommandError(409,'PRACTICE_STATE_CONFLICT','练习进度不完整')
  return {slot,next,page}
}

export function publicPracticeItem(moduleId:string,entry:Page|null,entryGuidance='') {
  const page=entry?.page
  return {itemId:entry?.pageId??(moduleId+'-ENTRY'),moduleId,type:page?'PRACTICE_'+page.kind:'MODULE_INSTRUCTION',
    currentStage:entry?.practiceId??'ENTRY',stem:page && 'stem' in page ? page.stem : page?.kind==='FEEDBACK'?'练习反馈':page?.text??'我已理解，开始本模块',
    stimulusText:page?'':entryGuidance,unlockedTeachingText:page?.kind==='FEEDBACK'?page.text:'',
    frames:page?.kind==='STORYBOARD'?page.frames.map(f=>({frameId:f.frameId,caption:f.text,accessibleText:f.text,assetUrl:null,width:0,height:0})):[],
    options:page?.kind==='CHOICE'?page.options.map(o=>({optionId:o.optionId,text:o.text})):[],
    responseFields:page?.kind==='TEXT'?[{fieldId:'text',prompt:page.stem,maxUtf16Length:page.maxLength}]:[],
    confidenceOptions:page?.kind==='CONFIDENCE'?[...page.options]:[],allowSkip:true as const,targetSeconds:0}
}
