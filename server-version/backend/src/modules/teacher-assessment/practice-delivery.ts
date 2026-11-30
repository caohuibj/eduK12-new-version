import { z } from 'zod'
import { compiledTeacherModules } from './study-publication'
import { loadTeacherBank, type TeacherScenario } from './release.manifest'
import type { compilePractice, PracticeInteraction } from './practice'
import type { AttemptManifest } from './attempt-plan'
import { StudyCommandError } from './study-service'

type Practice = ReturnType<typeof compilePractice>
type Page = NonNullable<ReturnType<Practice['currentPage']>>
type Slot = {instrumentKey:string;instrumentVersion:string;definitionHash:string;compiledRuntimeHash:string;interactions:PracticeInteraction[]}
export type PracticeCatalog = {bankHash:string;bankId:string;scenario:TeacherScenario;practice:Practice;slots:ReadonlyMap<string,Slot>}
const tasks:Record<string,PracticeInteraction[]> = {
  'A-LEARNING':['SINGLE_CHOICE','STAGED_CONFIRMATION','FREE_TEXT'],'A-REFLECTION':['SINGLE_CHOICE'],
  'B-OBS':['STORYBOARD','FREE_TEXT'],'B-CREATE':['STAGED_CONFIRMATION','FREE_TEXT'],'B-EXP':['FREE_TEXT'],'B-DYN':['SJT_SINGLE','STAGED_CONFIRMATION'],
  'C-RESOURCES':['SINGLE_CHOICE'],'C-REVISION':['STAGED_CONFIRMATION','FREE_TEXT'],
}
export function loadPracticeCatalog(root:string,scenario:TeacherScenario):PracticeCatalog {
  const bank=loadTeacherBank(root,scenario)
  const slots=new Map<string,Slot>()
  for (const {runtime,moduleId} of compiledTeacherModules(bank)) {
    const fixed=bank.fixedModules.find(m=>m.moduleId===moduleId)
    const interactions=new Set<PracticeInteraction>(tasks[moduleId])
    if (fixed) for (const item of fixed.items) {
      interactions.add(item.binary?'SINGLE_CHOICE':'SJT_SINGLE')
      if (item.confidencePrompt) interactions.add('CONFIDENCE')
    }
    if (!interactions.size) throw new Error('Missing practice interaction types for '+moduleId)
    slots.set(moduleId,{instrumentKey:runtime.instrumentKey,instrumentVersion:runtime.instrumentVersion,
      definitionHash:runtime.sourceDefinitionHash,compiledRuntimeHash:runtime.compiledRuntimeHash,interactions:[...interactions]})
  }
  return {scenario,bankHash:bank.bankHash,bankId:bank.bankId,practice:bank.practice,slots}
}

const stateSchema=z.object({contentHash:z.string().regex(/^[0-9a-f]{64}$/),completed:z.array(z.string().regex(/^[0-9a-f]{64}$/)),
  confirmed:z.array(z.string().min(1))}).strict()
export type PracticeState=z.infer<typeof stateSchema>
export function savedPracticeState(saved:unknown,practice:Practice) {
  if (saved===null) return {contentHash:practice.contentHash,completed:[] as string[],confirmed:[] as string[]}
  const parsed=stateSchema.safeParse(saved)
  if (!parsed.success || parsed.data.contentHash!==practice.contentHash)
    throw new StudyCommandError(409,'PRACTICE_VERSION_CONFLICT','原练习进度与冻结版本不一致')
  return parsed.data
}

export function currentPractice(catalog:PracticeCatalog,manifest:AttemptManifest,moduleId:string,moduleOrder:string[],session:{attemptId:string;attemptEpoch:number;formalStarted:boolean},state:PracticeState) {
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
  const next=catalog.practice.nextPractice(interactions,session,state.completed)
  const page=next ? catalog.practice.currentPage(next.kind,session,state.confirmed,state.completed) : null
  if ((next && !page) || (!next && state.confirmed.length)) throw new StudyCommandError(409,'PRACTICE_STATE_CONFLICT','练习进度不完整')
  return {slot,next,page}
}

export function publicPracticeItem(moduleId:string,entry:Page|null) {
  const page=entry?.page
  return {itemId:entry?.pageId??(moduleId+'-ENTRY'),moduleId,type:page?'PRACTICE_'+page.kind:'MODULE_INSTRUCTION',
    currentStage:entry?.practiceId??'ENTRY',stem:page && 'stem' in page ? page.stem : page?.kind==='FEEDBACK'?'练习反馈':page?.text??'我已理解，开始本模块',
    stimulusText:'',unlockedTeachingText:page?.kind==='FEEDBACK'?page.text:'',
    frames:page?.kind==='STORYBOARD'?page.frames.map(f=>({frameId:f.frameId,caption:f.text,accessibleText:f.text,assetUrl:null,width:0,height:0})):[],
    options:page?.kind==='CHOICE'?page.options.map(o=>({optionId:o.optionId,text:o.text})):[],
    responseFields:page?.kind==='TEXT'?[{fieldId:'text',prompt:page.stem,maxUtf16Length:page.maxLength}]:[],
    confidenceOptions:page?.kind==='CONFIDENCE'?[...page.options]:[],allowSkip:true as const,targetSeconds:0}
}
