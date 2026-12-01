import {readEducationMarkerSource,prelockEducationStandardSourceActors} from '../education-tools/assessment-resource.marker'
import {assertToolEntryPolicy} from '../assessment-governance/tool-entry-policy'
import {Prisma} from '@prisma/client'
import {z} from 'zod'
import {canonicalHash,retainImmutableCanonicalValue} from '../assessment-runtime/canonical'
import {AdminPermissionError} from '../admin-permissions/service'
import {ContentReleaseError,prepareRelease} from '../measurement-content/release'
import {readCurrentStandardCombination} from '../measurement-content/standard-combination-source'
import {standardAxisHashes,standardCombinationHash} from '../measurement-content/standard-combination'
import {assertTrainingStandardUse,standardCombinationPointerSchema,trainingStandardUseAuthoritySchema} from '../measurement-content/standard-combination-use'
import {assertScaleLibraryCollectionAllowed} from '../scale-library-governance/collection-guard'
import {frozenDatabaseScaleDefinition} from '../scale/scale-workflow.service'
import {frozenTripletInstruction,type Triplet} from '../survey/standard-triplet.model'
import {databaseContentSource,matchesStandardNativeScale} from '../scale/component-import/native-source'
import {scaleMeasurementRelease} from '../measurement-content/scale'
import {assertCurrentTrainingContentOwner} from './training-report-selection'
import {resolveScaleStartDeployment} from '../scale/deployment/service'
import {lockInstrumentSourceIdentity} from '../assessment-authorization/source-identity-lock'
import {freezeScaleRuntimeAtAttemptStart} from '../assessment-runtime/runtime-snapshot'
import {referenceSetHash,freezeExactReferenceBindings} from '../assessment-runtime/reference-binding'
import {readTrainingStandardUseConfigurationReceipt,sealTrainingStandardUseConfiguration,selectedConfigurationPointer,selectedConfigurationPointerSchema,trainingStandardSelectionSchema} from '../assessment-authorization/standard-configuration-binding'

const uuid=z.string().guid(),hash=z.string().regex(/^[a-f0-9]{64}$/),text=z.string().min(1).max(240)
export const trainingStandardSourceInput=z.object({itemId:uuid,combination:trainingStandardSelectionSchema,useGrantId:uuid.optional()}).strict()
const axis=z.object({version:text,axisHash:hash,sourceVersion:text}).strict()
export const trainingStandardReferenceSchema=z.object({schemaVersion:z.literal(1),compositeId:uuid,itemId:uuid,ownerId:text,scaleId:uuid,
 combination:standardCombinationPointerSchema.extend({toolKey:text,instrumentVersion:text,axes:z.object({CONTENT:axis,PARAMETERS:axis,REPORT:axis}).strict()}).strict(),
 measurement:z.object({releaseId:uuid,contentHash:hash,measurementHash:hash}).strict(),
 authority:trainingStandardUseAuthoritySchema,selectedBinding:selectedConfigurationPointerSchema.optional(),configurationName:z.string().trim().min(1).max(120).optional(),reportDisclosure:z.literal('EXISTING_TRAINING_POLICY'),
}).strict()
export const trainingStandardItemSourceSchema=z.object({reference:trainingStandardReferenceSchema,referenceHash:hash}).strict()
export type TrainingStandardReference=z.infer<typeof trainingStandardReferenceSchema>
export type TrainingStandardItemSource=z.infer<typeof trainingStandardItemSourceSchema>
export class TrainingStandardSourceError extends ContentReleaseError {readonly statusCode=409}
function fail(code:string):never{throw new TrainingStandardSourceError('CONTENT_TRAINING_STANDARD_'+code)}
type Purpose='NEW_REFERENCE'|'COLLECTION'

/** Course/public ownership is a business boundary, not another use-grant scope. Only
 * server-loaded composites/items may reach this helper. New and frozen use both
 * resolve the user's one exact MaterialGrant, never legacy canUseScale as well. */
export async function prepareTrainingStandardItemSource(tx:Prisma.TransactionClient,actorId:string,composite:any,
 item:{id:string;scaleId:string},selection:z.infer<typeof trainingStandardSelectionSchema>,purpose:Purpose='NEW_REFERENCE',useGrantId?:string,useGrantVersion?:number){
 const pointer=standardCombinationPointerSchema.parse({releaseId:selection.releaseId,combinationHash:selection.combinationHash})
 const expected=selection.selectedBinding===undefined?null:selectedConfigurationPointerSchema.parse(selection.selectedBinding)
 const questionnaire=composite.productKind==='QUESTIONNAIRE'&&['COURSE','GENERAL'].includes(composite.questionnaireType)
  &&(composite.questionnaireType!=='GENERAL'||composite.courseId==null&&(composite.questionnaireCourses??[]).length===0)
 const bundle=composite.productKind==='ASSESSMENT_BUNDLE'&&(composite.courseId!=null||composite.publicEnabled===true)
 if(!questionnaire&&!bundle
  ||purpose==='NEW_REFERENCE'&&!['DRAFT','PUBLISHED'].includes(composite.status))fail('COMPOSITE_UNAVAILABLE')
 const [header]=await tx.$queryRaw<Array<{tool_key:string;instrument_version:string;native_scale_id:string|null;measurement_release:{releaseId:string}|null}>>(Prisma.sql`
  SELECT tool_key,snapshot->>'instrumentVersion' AS instrument_version,snapshot#>>'{parts,CONTENT,reference,metadata,databaseSource,scaleId}' AS native_scale_id,measurement_release FROM survey_standard_releases WHERE id=${pointer.releaseId}`)
 if(!header?.measurement_release)fail('MEASUREMENT_REQUIRED')
 await lockInstrumentSourceIdentity(tx,{instrumentKey:header.tool_key,instrumentVersion:header.instrument_version},'READ')
 const expiry=await assertCurrentTrainingContentOwner(tx,{userId:actorId},composite)
 await tx.$queryRaw(Prisma.sql`SELECT id FROM scales WHERE id=${item.scaleId} FOR SHARE`)
 const scale=await tx.scale.findUnique({where:{id:item.scaleId}})
 if(!scale||purpose==='NEW_REFERENCE'&&(scale.instrumentClass!=='STANDARD'||scale.libraryEntryId||scale.status!=='PUBLISHED'))fail('SCALE_SOURCE_REQUIRED')
 if(purpose==='NEW_REFERENCE'&&(scale.instrumentVersion!==header.instrument_version||(header.native_scale_id?scale.id!==header.native_scale_id||scale.standardSourceKind!=='DB_IMPORTED'||scale.standardToolKey!==header.tool_key:scale.code!==header.tool_key||scale.standardSourceKind==='DB_IMPORTED')))fail('SCALE_SOURCE_CHANGED')
 const authority=await assertTrainingStandardUse(tx,{userId:actorId,combination:pointer,measurementReleaseId:header.measurement_release.releaseId,
  useGrantId:useGrantId??expected?.authorizationId,useGrantVersion:useGrantVersion??expected?.authorizationRevision})
 if(purpose==='NEW_REFERENCE')await tx.$queryRaw(Prisma.sql`SELECT id FROM scale_deployment_policies WHERE scale_id=${scale.id} AND status='ACTIVE' FOR SHARE`)
 const resolved=await readCurrentStandardCombination(tx,pointer,purpose),t=resolved.row.snapshot
 if(purpose==='NEW_REFERENCE'&&!matchesStandardNativeScale(scale,t))fail('SCALE_SOURCE_CHANGED')
 const selected=await readTrainingStandardUseConfigurationReceipt(tx,resolved,actorId,authority),selectedBinding=selected?.selectedBinding
 if(expected&&(!selectedBinding||canonicalHash(selectedConfigurationPointer(selectedBinding))!==canonicalHash(expected)))fail('SELECTED_BINDING_MISMATCH')
 await assertToolEntryPolicy(tx,{resourceKey:'standard-release:'+pointer.releaseId,fingerprint:pointer.combinationHash},'TRAINING')
 if(resolved.measurement.releaseId!==header.measurement_release.releaseId||header.tool_key!==t.toolKey||header.instrument_version!==t.instrumentVersion)fail('TOOL_VERSION_MISMATCH')
 if(purpose==='NEW_REFERENCE'){
  const installed=prepareRelease(scaleMeasurementRelease({localId:scale.code,version:resolved.measurement.version,instrumentVersion:scale.instrumentVersion,
   definition:frozenDatabaseScaleDefinition(scale),instrumentClass:'STANDARD',scope:resolved.measurement.scope}))
  if(installed.contentHash!==resolved.measurement.contentHash)fail('INSTALLED_CONTENT_MISMATCH')
  const bindings=await freezeExactReferenceBindings(tx,{instrumentType:'SCALE',instrumentKey:t.toolKey,
   selections:t.definition.referencePolicy.type==='declared'?t.definition.referencePolicy.selections:[]})
  assertNativeParameters(t.references,bindings)
 }
 await assertScaleLibraryCollectionAllowed(tx,[resolved.measurement.releaseId])
 const stops=await tx.$queryRaw<Array<{target_id:string}>>(Prisma.sql`SELECT target_id FROM scale_library_emergency_stops WHERE target_kind='TRAINING_SCALE' AND target_id=${scale.id}`)
 if(stops.length)fail('SCALE_EMERGENCY_STOPPED')
 const reference=trainingStandardReferenceSchema.parse({schemaVersion:1,compositeId:composite.id,itemId:item.id,ownerId:actorId,scaleId:scale.id,
  combination:{...pointer,toolKey:t.toolKey,instrumentVersion:t.instrumentVersion,
   axes:Object.fromEntries(Object.entries(t.parts).map(([a,p])=>[a,{version:p.version,axisHash:p.hash,sourceVersion:p.sourceVersion}]))},
  measurement:{releaseId:resolved.measurement.releaseId,contentHash:resolved.measurement.contentHash,measurementHash:resolved.measurement.content.measurementHash},
  authority,...(selectedBinding?{selectedBinding:selectedConfigurationPointer(selectedBinding)}:{}),...(selected?.configurationName?{configurationName:selected.configurationName}:{}),reportDisclosure:'EXISTING_TRAINING_POLICY'})
 const current=await assertTrainingStandardUse(tx,{userId:actorId,combination:pointer,measurementReleaseId:resolved.measurement.releaseId,
  useGrantId:authority.useGrantId,useGrantVersion:authority.useGrantVersion})
 if(canonicalHash(current)!==canonicalHash(authority))fail('USE_AUTHORITY_CHANGED')
 const [clock]=await tx.$queryRaw<Array<{now:Date}>>(Prisma.sql`SELECT clock_timestamp() AS now`)
 if(!clock||expiry&&expiry<=clock.now)fail('OWNER_EXPIRED')
 if(purpose==='NEW_REFERENCE'){
  const deployment=await resolveScaleStartDeployment({db:tx,scale,requestedMode:'COMPOSITE',now:clock.now,
   ...(t.effectiveDisclosure?{exactStandard:{instrumentKey:t.toolKey,instrumentVersion:t.instrumentVersion}}:{})})
  if(!deployment.allowNewStarts)fail('DEPLOYMENT_OR_RIGHTS_UNAVAILABLE:'+deployment.reasons.join(','))
 }
 return {reference:retainImmutableCanonicalValue(reference),referenceHash:canonicalHash(reference),resolved}
}

export function decodeTrainingStandardItemSource(raw:unknown,context?:{compositeId:string;itemId:string;scaleId:string;ownerId:string}){
 const source=trainingStandardItemSourceSchema.parse(raw),r=source.reference
 if(canonicalHash(r)!==source.referenceHash)fail('REFERENCE_HASH_MISMATCH')
 const hashes=Object.fromEntries(Object.entries(r.combination.axes).map(([a,p])=>[a,p.axisHash])) as ReturnType<typeof standardAxisHashes>
 if(standardCombinationHash(r.combination.toolKey,hashes)!==r.combination.combinationHash)fail('COMBINATION_HASH_MISMATCH')
 if(r.selectedBinding){
  const axis=(a:'CONTENT'|'PARAMETERS'|'REPORT')=>({version:r.combination.axes[a].version,hash:r.combination.axes[a].axisHash})
  const sourceIdentity={row:{id:r.combination.releaseId,combination_hash:r.combination.combinationHash,snapshot:{
   toolKey:r.combination.toolKey,instrumentVersion:r.combination.instrumentVersion,parts:{CONTENT:axis('CONTENT'),PARAMETERS:axis('PARAMETERS'),REPORT:axis('REPORT')}}},measurement:r.measurement}
  const sealed=sealTrainingStandardUseConfiguration(sourceIdentity,r.ownerId,r.authority,1)
  if(canonicalHash(selectedConfigurationPointer(sealed))!==canonicalHash(r.selectedBinding))fail('SELECTED_BINDING_MISMATCH')
 }
 if(context&&(r.compositeId!==context.compositeId||r.itemId!==context.itemId||r.scaleId!==context.scaleId||r.ownerId!==context.ownerId))fail('BINDING_IDENTITY_MISMATCH')
 return source
}

/** Teacher display after the caller's container/data ACL. This is a frozen
 * identity summary, never current authority or a source body. */
export function trainingStandardCombinationSummary(raw:unknown){
 const {combination,configurationName,selectedBinding}=decodeTrainingStandardItemSource(raw).reference
 return {instrumentVersion:combination.instrumentVersion,configurationName:configurationName??null,authorizationMode:selectedBinding?'PRECISE':'LEGACY',axisVersions:{
  CONTENT:combination.axes.CONTENT.version,PARAMETERS:combination.axes.PARAMETERS.version,REPORT:combination.axes.REPORT.version}}
}

export async function verifyStoredTrainingStandardItem(tx:Prisma.TransactionClient,composite:any,item:any,purpose:Purpose='NEW_REFERENCE'):Promise<Awaited<ReturnType<typeof prepareTrainingStandardItemSource>>>{
 if(composite.productKind==='ORGANIZATION_RESOURCE'){
  const snapshot=composite.trainingContentSnapshot as {units?:Array<{itemId:string;source:{educationBinding?:unknown}}> }|null
  const binding=snapshot?.units?.find(unit=>unit.itemId===item.id)?.source.educationBinding
  if(!binding)fail('EDUCATION_BINDING_REQUIRED')
  const exact=await readEducationMarkerSource(tx,binding,{compositeId:composite.id,itemId:item.id,ownerId:composite.createdBy},'NEW_USE')
  if(canonicalHash(item.standardCombinationSource)!==canonicalHash(exact.item.standardCombinationSource))fail('BINDING_IDENTITY_MISMATCH')
  // The independently published education delivery and its pinned target
  // distribution grants authorize this entry; original Training source rights
  // are separately rechecked by the recursive original-container verifier.
  if(!exact.source.createdBy)fail('BINDING_IDENTITY_MISMATCH')
  await prelockEducationStandardSourceActors(tx,exact.source.createdBy,[exact.item])
  return verifyStoredTrainingStandardItem(tx,exact.source,exact.item,purpose)
 }
 const stored=decodeTrainingStandardItemSource(item.standardCombinationSource,{compositeId:composite.id,itemId:item.id,scaleId:item.scaleId,ownerId:composite.createdBy})
 const r=stored.reference,current=await prepareTrainingStandardItemSource(tx,r.ownerId,composite,item,r.combination,purpose,r.authority.useGrantId,r.authority.useGrantVersion)
 if(current.referenceHash!==stored.referenceHash)fail('FROZEN_IDENTITY_CHANGED')
 return current
}

/** Read-only preview; the item writer persists this exact reference separately. */
export async function freezeTrainingStandardReference(tx:Prisma.TransactionClient,actorId:string,compositeId:string,raw:unknown){
 const input=trainingStandardSourceInput.parse(raw)
 await tx.$queryRaw(Prisma.sql`SELECT id FROM composite_assessments WHERE id=${compositeId} AND created_by=${actorId} FOR SHARE`)
 const composite=await tx.compositeAssessment.findUnique({where:{id:compositeId},include:{questionnaireCourses:true,items:true}})
 if(!composite||composite.createdBy!==actorId)throw new AdminPermissionError(404,'测量实例或工具来源不存在')
 const item=composite.items.find(i=>i.id===input.itemId)
 if(!item||item.type!=='SCALE'||!item.scaleId)fail('SCALE_SOURCE_REQUIRED')
 const {reference,referenceHash}=await prepareTrainingStandardItemSource(tx,actorId,composite,{id:item.id,scaleId:item.scaleId},input.combination,'NEW_REFERENCE',input.useGrantId)
 return {reference,referenceHash}
}

/** The approved P/R definition reaches the native runtime. Existing exact native
 * P records must match the immutable approved P, never a latest/default set. */
export async function freezeTrainingStandardScaleRuntime(
 tx:Prisma.TransactionClient,
 source:Awaited<ReturnType<typeof verifyStoredTrainingStandardItem>>,
 publishedArtifact?:import('../assessment-runtime/published-scale-artifact').PublishedScaleArtifact,
){
 return freezeExactStandardScaleRuntime(tx,source.resolved.row.snapshot,publishedArtifact)
}

/** Native freezing only. Each product must supply its own source/use proof. */
export async function freezeExactStandardScaleRuntime(
 tx:Prisma.TransactionClient,
 t:import('../survey/standard-triplet.model').Triplet,
 publishedArtifact?:import('../assessment-runtime/published-scale-artifact').PublishedScaleArtifact,
){
 // Standard combinations freeze the versioned source instruction with the
 // exact approved tool version (presentation content, outside the P/R hash).
 return freezeExactStandardScaleDefinition(tx,exactStandardScaleRuntimeInput(t),publishedArtifact)
}

export type ExactStandardScaleRuntimeInput=Pick<Triplet,'toolKey'|'instrumentVersion'|'definition'|'references'|'effectiveDisclosure'>&{
 instruction:import('../assessment-runtime/frozen-scale-instruction').FrozenScaleInstruction|null
 importedScaleId?:string
 publishedArtifact?:import('../assessment-runtime/published-scale-artifact').PublishedScaleArtifact
}

export function exactStandardScaleRuntimeInput(t:Triplet):ExactStandardScaleRuntimeInput{
 return {toolKey:t.toolKey,instrumentVersion:t.instrumentVersion,definition:t.definition,references:t.references,effectiveDisclosure:t.effectiveDisclosure,
  instruction:frozenTripletInstruction(t),importedScaleId:databaseContentSource(t.parts.CONTENT)?.scaleId}
}

/** Pure native seam for an independently authorized immutable source. Instruction
 * provenance is validated by that source's seal, not reconstructed on resume. */
export async function freezeExactStandardScaleDefinition(
  tx:Prisma.TransactionClient,
  t:ExactStandardScaleRuntimeInput,
  publishedArtifact?:import('../assessment-runtime/published-scale-artifact').PublishedScaleArtifact,
){
 const artifact = publishedArtifact ?? t.publishedArtifact
 const frozen=await freezeScaleRuntimeAtAttemptStart(tx,{instrumentKey:t.toolKey,instrumentVersion:t.instrumentVersion,definition:t.definition,requestedMode:'COMPOSITE',instruction:t.instruction,importedScaleId:t.importedScaleId,
  ...(t.effectiveDisclosure?{standardReport:{effectiveDisclosure:t.effectiveDisclosure,references:t.references}}:{}),...(artifact?{publishedArtifact:artifact}:{})})
 assertNativeParameters(t.references,frozen.referenceBindings)
 return frozen
}
function assertNativeParameters(sets:Parameters<typeof referenceSetHash>[0][],bindings:Array<{referenceVersion:string;referenceHash:string}>){
 for(const binding of bindings){const set=sets.find(r=>r.referenceVersion===binding.referenceVersion)
  if(!set||referenceSetHash(set)!==binding.referenceHash)fail('NATIVE_PARAMETER_BINDING_MISMATCH')}
}
