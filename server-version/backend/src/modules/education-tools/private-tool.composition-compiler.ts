import { isCognitiveAbilitySchoolExaminerConfig } from '../cognitive-ability/runtime/entry-admission-roles'
import {teachingEvaluationAdmission} from '../form/teaching-evaluation'
import { isExaminerTask } from '../cognitive/school-performance/config'
import { reviewedOralIdentity } from '../cognitive/tasks/hanziwordreading/administration'
import {validateContextFormItems} from '../assessment-context/context'
import {isExpertComposition,supportsExpertSource} from './expert-observation.contract'
import {requiredScaleContextKeys} from '../scale/policy/context-preflight'
import {readEducationStandardSources,type EducationStandardLeaf} from './public-source.standard'
import {Prisma,type EducationPrivateToolVersion} from '@prisma/client'
import {privateCompositionDefinitionSchema,type PrivateCompositionDefinition} from './private-tool.composition-contracts'
import {privateToolFail,type PrivateToolContext} from './private-tool.contracts'
import {privateToolScope} from './private-tool.access'
import {privateToolContentHash,validatePrivateToolDefinition} from './private-tool.definition'
import {privateToolImageReferences} from './private-tool.media-definition'
import {compilePrivateFormRuntime} from './private-tool.form-runtime-adapter'
import {assessmentAssetSelect,validateAssessmentAssetCatalog} from '../assessment-media/assessment-asset'
import type {ScaleDefinitionV2} from '../scale/scale-definition'
import {canonicalHash} from '../assessment-runtime/canonical'
import type {GovernedArtifact} from '../survey/governed-tool.model'
import {governedMediaBlocker,governedMediaRefs} from '../survey/governed-tool.media'
import {compileEducationApplicability,educationApplicabilitySchema} from '../scale-library-governance/education-applicability'
import {educationPublicSourceKey,educationBlockPublicSource} from './public-source.identity'
import {readEducationCognitiveSources,educationCognitiveLeafKey,type EducationCognitiveLeaf} from './native-source.cognitive'
import {readEducationSjtSources,type EducationSjtLeaf} from './native-source.sjt'
import {assertEducationNativeSourceLocks} from './native-source.locks'
import {readEducationPublicUse} from './public-source.catalog'
import {readEducationLibrarySources,type EducationLibraryLeaf} from './library-source.scale'
import {readEducationLibrarySourceUses} from './library-source.catalog'
import {readLockedEducationLibraryUses,type LockedEducationLibraryUses} from './library-source.use'
import {assertAssessmentAssetReferencesReady} from '../assessment-media/assessment-asset'
import {selectedSourceBindingsFromBlocks} from './selected-source-binding'
import {parseSchoolPrivateGroupSelection} from './school-private-group-selection'
import {teacherCompositionGroupChoice,readTeacherCompositionLibraryGroupChoices} from './teacher-composition-group-source'
import {schoolPrivateScaleGroupChoice} from './school-private-group-source'

export type CompositionLeaf={provider:'LIBRARY_SCALE';kind:'SCALE';version:Pick<EducationPrivateToolVersion,'id'|'toolId'|'title'|'contentHash'>;definition:ScaleDefinitionV2;library:EducationLibraryLeaf}|{provider:'STANDARD_SCALE';kind:'SCALE';version:Pick<EducationPrivateToolVersion,'id'|'toolId'|'title'|'contentHash'>;definition:ScaleDefinitionV2;standard:EducationStandardLeaf}|({provider:'PRIVATE_VERSION';version:EducationPrivateToolVersion}&(
 {kind:'SCALE';definition:ScaleDefinitionV2}|{kind:'FORM';form:ReturnType<typeof compilePrivateFormRuntime>}))|
 {provider:'PUBLIC_FORM';kind:'FORM';version:Pick<EducationPrivateToolVersion,'id'|'toolId'|'title'|'contentHash'>;
  sourceInstruction?:string;form:ReturnType<typeof compilePrivateFormRuntime>}|
 {provider:'COGNITIVE_CONFIG';kind:'COGNITIVE';version:Pick<EducationPrivateToolVersion,'id'|'toolId'|'title'|'contentHash'>;native:EducationCognitiveLeaf}|
 {provider:'SJT_RELEASE';kind:'SJT';version:Pick<EducationPrivateToolVersion,'id'|'toolId'|'title'|'contentHash'>;native:EducationSjtLeaf}
export const compositionLeafKey=(source:{provider:string;versionId:string;profile?:string;artifactHash?:string})=>source.provider+':'+source.versionId+(source.profile?':'+source.profile:'')+(source.artifactHash?':'+source.artifactHash:'')
export type CompiledPrivateComposition={definition:PrivateCompositionDefinition;leaves:Map<string,CompositionLeaf>;publicUseExpiresAt?:Date}

/** Already-authorized request only. One bounded source read, one optional media
 * read; no draft/latest selection, runtime writes, cross-product API or cache. */
export async function compilePrivateComposition(tx:Prisma.TransactionClient,c:PrivateToolContext,raw:unknown,options:{purpose?:'FREEZE';libraryUses?:LockedEducationLibraryUses}={}):Promise<CompiledPrivateComposition>{
 const definition=privateCompositionDefinitionSchema.parse(raw)
 if(!definition.blocks.length)privateToolFail('PRIVATE_TOOL_DEFINITION_INCOMPLETE',400,[{path:'blocks',severity:'error',message:'请加入至少一个固定版本工具'}])
 if(definition.administration.population!==(c.entry==='SCHOOL'?'STUDENT':'TEACHER'))
  privateToolFail('PRIVATE_COMPOSITION_VARIANT_UNSUPPORTED',400)
 const expert=isExpertComposition(definition)
 if(expert&&definition.administration.responseMode==='EXPERT_REPORT'&&definition.administration.targetKind!=='PERSON'&&definition.blocks.some(block=>block.source.kind==='SCALE'))
  privateToolFail('PRIVATE_COMPOSITION_EXPERT_PERSON_TARGET_REQUIRED',400)
 // A student respondent's background cannot silently become the evaluated
 // teacher's scientific reference context. This slice admits no personal page.
 if(definition.administration.responseMode==='STUDENT_REPORT'&&definition.contextFields?.length)
  privateToolFail('PRIVATE_COMPOSITION_STUDENT_CONTEXT_UNSUPPORTED',400)
 const librarySources=definition.blocks.filter(block=>block.source.provider==='LIBRARY_SCALE').map(block=>block.source)
 const libraryIds=[...new Set(librarySources.map(source=>source.versionId))]
 const libraryUses=libraryIds.length?(options.purpose==='FREEZE'?readLockedEducationLibraryUses(tx,c,options.libraryUses):
  await readEducationLibrarySourceUses(tx,c,libraryIds)):new Map()
 if(libraryIds.some(id=>!libraryUses.has(id)))privateToolFail('LIBRARY_SOURCE_USE_REQUIRED',403)
 const publicSources=definition.blocks.map(block=>block.source).filter(source=>educationBlockPublicSource(source)!==null)
 const publicKeys=publicSources.map(source=>educationPublicSourceKey(educationBlockPublicSource(source)!))
 const publicUse=await readEducationPublicUse(tx,c,publicKeys,true,selectedSourceBindingsFromBlocks(definition.blocks),true)
 if(publicUse.size!==new Set(publicKeys).size)privateToolFail('PUBLIC_SOURCE_USE_REQUIRED',403)
 const ids=[...new Set(definition.blocks.filter(block=>block.source.provider==='PRIVATE_VERSION').map(block=>block.source.versionId))]
 const rows=ids.length?await tx.educationPrivateToolVersion.findMany({where:{id:{in:ids},...privateToolScope(c),kind:{in:['SCALE','FORM']}}}):[]
 const byId=new Map(rows.map(row=>[row.id,row])),leaves=new Map<string,CompositionLeaf>()
 const cognitiveSources=definition.blocks.flatMap(block=>block.source.provider==='COGNITIVE_CONFIG'?[block.source]:[])
 const cognitive=await readEducationCognitiveSources(tx,c,cognitiveSources)
 for(const source of cognitiveSources){
  const native=cognitive.get(educationCognitiveLeafKey(source))!
  if(native.config.testType==='motorretention')privateToolFail('EDUCATION_COGNITIVE_ADMINISTRATION_MISMATCH',400)
  const oral = isExaminerTask(native.config.testType)
  const teacherObserver = c.entry==='SCHOOL' && definition.administration.responseMode==='TEACHER_REPORT'
  const pinnedObserver = teacherObserver && native.artifact && native.descriptor.artifactHash && native.descriptor.selectedBinding
    && (reviewedOralIdentity(native.config) || isCognitiveAbilitySchoolExaminerConfig({ ...native.config, configJson: native.config.config }))
  if (definition.administration.responseMode === 'SELF' ? oral : !pinnedObserver)
   privateToolFail('EDUCATION_COGNITIVE_ADMINISTRATION_MISMATCH',400)
  leaves.set(compositionLeafKey(source),{provider:'COGNITIVE_CONFIG',kind:'COGNITIVE',version:{id:source.versionId,toolId:source.versionId,title:native.config.name,contentHash:source.contentHash},native})
 }
 const sjtSources=definition.blocks.flatMap(block=>block.source.provider==='SJT_RELEASE'?[block.source]:[])
 assertEducationNativeSourceLocks(tx,sjtSources.map(source=>source.versionId))
 const sjt=await readEducationSjtSources(tx,sjtSources,c.entry)
 for(const source of sjtSources){
  const native=sjt.get(source.versionId)!
  leaves.set(compositionLeafKey(source),{provider:'SJT_RELEASE',kind:'SJT',version:{id:source.versionId,toolId:source.versionId,title:native.title,contentHash:source.contentHash},native})
 }
 for(const block of definition.blocks){
  if(block.source.provider!=='PRIVATE_VERSION')continue
  const row=byId.get(block.source.versionId)
  if(!row||row.kind!==block.source.kind||row.contentHash!==block.source.contentHash)
   privateToolFail('PRIVATE_COMPOSITION_SOURCE_NOT_FOUND',404)
  const key=compositionLeafKey(block.source)
  if(leaves.has(key))continue
  if(row.contentHash!==privateToolContentHash(block.source.kind,row.title,row.definition))privateToolFail('PRIVATE_TOOL_HASH_MISMATCH')
  if(row.kind==='SCALE'){
   const checked=validatePrivateToolDefinition('SCALE',row.definition)
   if(!checked.valid||!checked.definition)privateToolFail('PRIVATE_TOOL_DEFINITION_INCOMPLETE',400,checked.issues)
   const scale=checked.definition as ScaleDefinitionV2
   if(expert&&scale.respondentType!=='expert_report')privateToolFail('PRIVATE_COMPOSITION_EXPERT_SCALE_DECLARATION_REQUIRED',400)
   if(scale.referencePolicy.type!=='none')privateToolFail('PRIVATE_TOOL_RUNTIME_REFERENCE_UNSUPPORTED')
   leaves.set(key,{provider:'PRIVATE_VERSION',version:row,kind:'SCALE',definition:scale})
  }else leaves.set(key,{provider:'PRIVATE_VERSION',version:row,kind:'FORM',form:compilePrivateFormRuntime(row.definition)})
 }
 const standards=await readEducationStandardSources(tx,publicSources.filter(source=>source.provider==='STANDARD_SCALE'),definition.administration)
 for(const standard of standards.values())leaves.set('STANDARD_SCALE:'+standard.row.id,{provider:'STANDARD_SCALE',kind:'SCALE',standard,definition:standard.row.snapshot.definition,
  version:{id:standard.row.id,toolId:standard.row.id,title:standard.row.snapshot.title,contentHash:standard.row.combination_hash}})
 const libraries=await readEducationLibrarySources(tx,librarySources,definition.administration)
 for(const library of libraries.values())leaves.set('LIBRARY_SCALE:'+library.row.entryId,{provider:'LIBRARY_SCALE',kind:'SCALE',library,definition:library.definition,
  version:{id:library.row.entryId,toolId:library.row.entryId,title:library.row.snapshot.title,contentHash:library.row.snapshotHash}})
 const formSources=publicSources.filter(source=>source.provider==='PUBLIC_FORM')
 const publicIds=[...new Set(formSources.map(source=>source.versionId))]
 const publicRows=publicIds.length?await tx.$queryRaw<Array<{id:string;title:string;snapshot_hash:string;snapshot:GovernedArtifact}>>(Prisma.sql`
  SELECT id,title,snapshot_hash,snapshot FROM survey_governed_tools t WHERE id IN (${Prisma.join(publicIds)}) AND family='FORM' AND state='ONLINE' AND ${teachingEvaluationAdmission(c.entry,true)} ORDER BY id FOR SHARE`):[]
 let peerFormCount=0
 const publicMedia:Array<{id:string;refs:ReturnType<typeof governedMediaRefs>}>=[]
 for(const source of formSources){
  const key=compositionLeafKey(source)
  const row=publicRows.find(row=>row.id===source.versionId)
  if(!row||row.snapshot_hash!==source.contentHash||canonicalHash(row.snapshot)!==source.contentHash||row.snapshot.family!=='FORM'
   ||!row.snapshot.unit||row.snapshot.unit.ref.kind!=='FORM')privateToolFail('PUBLIC_FORM_SOURCE_UNAVAILABLE',404)
  if(leaves.has(key))continue
  const annotations=row.snapshot.reference.metadata.annotations as Record<string,unknown>|undefined
  if(annotations?.teachingEvaluationRole==='PEER'){
   if(annotations.fieldObserverRole!=='PEER'||!row.snapshot.unit.provenance.formRelease)
    privateToolFail('PUBLIC_FORM_PEER_RELEASE_REQUIRED',400)
   if(definition.administration.responseMode!=='EXPERT_REPORT'||definition.administration.targetKind!=='PERSON')
    privateToolFail('PUBLIC_FORM_PEER_TEACHER_REQUIRED',400)
   peerFormCount++
  }
  if(definition.administration.responseMode==='EXPERT_REPORT'){
   if(!supportsExpertSource(annotations?.educationExpertApplicability,definition.administration))privateToolFail('PUBLIC_FORM_EXPERT_DECLARATION_REQUIRED',400)
  }else{
   const declared=educationApplicabilitySchema.safeParse(annotations?.educationApplicability)
   if(!declared.success)privateToolFail('PUBLIC_FORM_APPLICABILITY_REQUIRED',400)
   const declaration=compileEducationApplicability(declared.data)
   if(!declaration.variants.some(variant=>variant.population===definition.administration.population&&variant.responseMode===definition.administration.responseMode))privateToolFail('PUBLIC_FORM_VARIANT_UNSUPPORTED',400)
  }
  const unit=row.snapshot.unit
  if(governedMediaBlocker(unit))privateToolFail('PUBLIC_FORM_MEDIA_NOT_SHARED',403)
  const refs=governedMediaRefs(unit)
  if(refs.length)publicMedia.push({id:row.id,refs})
  leaves.set(key,{provider:'PUBLIC_FORM',kind:'FORM',version:{id:row.id,toolId:row.id,title:row.title,contentHash:row.snapshot_hash},
   ...(unit.instruction?{sourceInstruction:unit.instruction}:{}),form:compilePrivateFormRuntime(unit.displayDefinition)})
 }
 if(peerFormCount>0&&(peerFormCount!==publicIds.length||definition.blocks.some(block=>block.source.provider!=='PUBLIC_FORM')))
  privateToolFail('PUBLIC_FORM_PEER_COMPOSITION_REQUIRES_PEER_FORMS',400)
 if(publicMedia.length){
  const refs=[...new Map(publicMedia.flatMap(row=>row.refs).map(ref=>[ref.assetId,ref])).values()]
  const pins=await tx.assetReference.findMany({where:{entityType:'SurveyGovernedTool',entityId:{in:publicMedia.map(row=>row.id)},field:'media',assetId:{in:refs.map(ref=>ref.assetId)}},select:{entityId:true,assetId:true}})
  if(publicMedia.some(row=>row.refs.some(ref=>!pins.some(pin=>pin.entityId===row.id&&pin.assetId===ref.assetId))))privateToolFail('PUBLIC_FORM_MEDIA_NOT_SHARED',403)
  await assertAssessmentAssetReferencesReady(refs,tx)
 }
 const fields=definition.contextFields??[]
 const contextIssues=validateContextFormItems(fields.map((field,index)=>({id:String(index),type:field.formType,label:field.formLabel,required:true,position:0,contextKey:field.contextKey,options:field.formOptions})),[1])
 if(contextIssues.length)privateToolFail('PRIVATE_COMPOSITION_CONTEXT_INVALID',400,contextIssues.map(issue=>({...issue,severity:'error' as const})))
 for(const leaf of leaves.values())if(leaf.provider==='STANDARD_SCALE'){
  const policy=leaf.standard.row.snapshot.parts.CONTENT.reference.metadata.applicability as Parameters<typeof requiredScaleContextKeys>[0]
  if(requiredScaleContextKeys(policy).some(key=>!fields.some(field=>field.contextKey===key)))privateToolFail('PRIVATE_COMPOSITION_CONTEXT_REQUIRED',400)
 }
 // U was checked before loading public bodies; its SHARE locks remain through
 // freeze. Only interval expiry needs a final post-materialization clock check.
 const references=[...leaves.values()].filter(leaf=>leaf.provider==='PRIVATE_VERSION').map(leaf=>({versionId:leaf.version.id,
  refs:privateToolImageReferences(leaf.kind,leaf.kind==='SCALE'?leaf.definition:leaf.form.definition)}))
 const assets=[...new Set(references.flatMap(row=>row.refs.all.map(ref=>ref.assetId)))]
 if(assets.length){
  const rows=await tx.storedAsset.findMany({where:{id:{in:assets},ownerId:c.principal.userId,accessScope:'PRIVATE',
   scopeId:{startsWith:`education-private:${c.entry}:${c.organizationId}:`},deletedAt:null},
   select:{...assessmentAssetSelect,references:{where:{entityType:'EducationPrivateToolVersion',entityId:{in:ids},field:{in:['stimuli','reports']}},select:{entityId:true,field:true}}}})
  for(const {versionId,refs} of references){
   if(!validateAssessmentAssetCatalog(refs.all,rows).valid||(['stimuli','reports'] as const).some(field=>
    refs[field].some(ref=>!rows.some(row=>row.id===ref.assetId&&row.references.some(pin=>pin.entityId===versionId&&pin.field===field)))))
    privateToolFail('PRIVATE_TOOL_RUNTIME_MEDIA_IDENTITY_INVALID')
  }
 }
 const count=definition.blocks.reduce((n,block)=>{
  const leaf=leaves.get(compositionLeafKey(block.source))!
  return n+(leaf.kind!=='FORM'?1:leaf.form.sections.reduce((sum,page)=>sum+page.items.length,0))
 },0)
 if(count>1000)privateToolFail('PRIVATE_COMPOSITION_RUNTIME_TOO_LARGE',400)
 if(definition.groupReporting){
  const libraryGroups=c.entry==='TEACHER'?await readTeacherCompositionLibraryGroupChoices(tx,definition.blocks.flatMap(block=>block.source.provider==='LIBRARY_SCALE'?[{
   blockId:block.blockId,versionId:block.source.versionId,contentHash:block.source.contentHash,groupPolicy:definition.groupReporting!.leaves.find(leaf=>leaf.blockId===block.blockId)?.groupPolicy}]:[]),'NEW_USE'):new Map()
  const sources=definition.blocks.flatMap(block=>{
   const leaf=leaves.get(compositionLeafKey(block.source))!
   const choice=c.entry==='TEACHER'&&leaf.provider==='LIBRARY_SCALE'?libraryGroups.get(block.blockId):c.entry==='TEACHER'?teacherCompositionGroupChoice(leaf.version,{provider:leaf.provider,kind:leaf.kind,
    metricKeys:leaf.kind==='SCALE'?leaf.definition.scoring.scores.map(score=>score.key):leaf.kind==='COGNITIVE'||leaf.kind==='SJT'?leaf.native.measurement.content.metrics.map(metric=>metric.metricKey):[],
    license:leaf.provider==='PRIVATE_VERSION'&&leaf.kind==='SCALE'?leaf.definition.license:null}):
    leaf.provider==='PRIVATE_VERSION'&&leaf.kind==='SCALE'?schoolPrivateScaleGroupChoice(leaf.version,leaf.definition):null
   return choice?[{...choice,blockId:block.blockId}]:[]
  })
  parseSchoolPrivateGroupSelection(definition.groupReporting,{entry:c.entry,administration:definition.administration,sources})
 }
 const deadlines=[...[...publicUse.values()].map(use=>use.expiresAt),...[...libraryUses.values()].map(use=>use.expiresAt).filter((date):date is Date=>date instanceof Date)]
 return {definition,leaves,...(deadlines.length?{publicUseExpiresAt:new Date(Math.min(...deadlines.map(date=>date.getTime())))}:{})}
}
