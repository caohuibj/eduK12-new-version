import { isCognitiveAbilitySchoolExaminerConfig } from '../cognitive-ability/runtime/entry-admission-roles'
import {reviewedOralIdentity} from '../cognitive/tasks/hanziwordreading/administration'
import { getCachedPublicTemplate, publicTemplatesForDatabase, type PublicTemplateStore } from '../assessment-runtime/public-templates'
import { appendPublishedStartPlans, type PublishedStartScale } from '../assessment-runtime/published-start-plans'
import {loadCognitiveProfileArtifact} from '../assessment-authorization/cognitive-profile-artifact'
import {readTrainingCognitiveTaskBinding,trainingCognitiveTaskBindingSchema} from '../assessment-authorization/training-cognitive-profile-use'
import {assertCognitiveAssignmentFreeze} from '../assessment-authorization/cognitive-profile-assignment'
import {assertCompositionPublicContent} from '../education-tools/private-tool.composition-content'
import {educationNativeDescriptorSchema} from '../education-tools/native-source.contracts'
import {educationStandardSourceSchema,educationLibrarySourceSchema} from '../education-tools/private-tool.composition-contracts'
import {educationMarkerBindingSchema} from '../education-tools/assessment-resource.marker-contract'
import {educationCompositionBindingSchema,educationCompositionRuntimeAnchorSchema,type EducationCompositionPolicyBinding,type EducationCompositionRuntimeAnchor} from '../education-tools/private-tool.composition-contracts'
import {readEducationMarkerSource} from '../education-tools/assessment-resource.marker'
import {readPrivateRuntimeScaleSource,assertPrivateRuntimeCompositeIdentity} from '../education-tools/private-tool.runtime-source'
import {readLibraryScaleMeasurementSource,readLibraryScaleMeasurementSources} from '../scale-library-governance/training-source'
import {trainingReferencePolicySchema} from './training-reference-selection'
import {decodeTrainingStandardItemSource,exactStandardScaleRuntimeInput,trainingStandardItemSourceSchema,verifyStoredTrainingStandardItem,type ExactStandardScaleRuntimeInput} from './training-standard-combination'
import {readCurrentStandardCombination} from '../measurement-content/standard-combination-source'
import {frozenTripletInstruction} from '../survey/standard-triplet.model'
import {readTrainingStandardContentIdentity} from './training-standard-content'
import {materializeStandardCombinationContent,previewStandardCombinationContent} from '../measurement-content/standard-combination-content'
import {readStaticSjtMeasurementForStart,recheckStaticSjtConsumerLicense} from '../situational/static-measurement-release'
import { validateTrainingReportPointer } from './training-report-selection'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import type {EducationSlotPresentation} from '../assessment-runtime/attempt-runtime'
import { getContentRelease, getContentReleaseBatch } from '../measurement-content/repository'
import { ContentReleaseError, prepareRelease, type ReleaseInput } from '../measurement-content/release'
import { scaleMeasurementRelease } from '../measurement-content/scale'
import { cognitiveMeasurementRelease } from '../measurement-content/cognitive'
import { sjtMeasurementRelease } from '../measurement-content/sjt'
import { frozenDatabaseScaleDefinition } from '../scale/scale-workflow.service'
import { resolveFrozenScaleInstructionForScale } from '../scale/onboarding/instrument-registry'
import { freezeLibraryScalePresentation } from '../scale/scale-presentation'
import { appendPublishedScaleArtifact, buildPublishedScaleArtifact, loadPublishedScaleArtifacts, type PublishedScaleArtifact, type PublishedScaleArtifactRef } from '../assessment-runtime/published-scale-artifact'
import { loadLegacyScaleArtifactMap } from './training-legacy-scale-artifacts'
import { requireCognitiveRegistryEntry } from '../cognitive/cognitive.registry'
import { decryptCognitivePayload } from '../cognitive/cognitive.security'
import { hashResolvedConfig } from '../cognitive/profile-freeze'
import { listSituationPackages } from '../situational/situation-package.registry'
import { situationalReleaseKey, type ResolvedSituationalRelease } from '../situational/situational-release.service'

const text=z.string().min(1).max(240),digest=z.string().regex(/^[a-f0-9]{64}$/)
const sourceSchema=z.object({kind:z.enum(['SCALE','COGNITIVE_CONFIG','SJT_AUTHOR_RELEASE','STATIC_SJT_REGISTRY']),id:text,ownerId:text.optional(),
  cognitiveProfile:trainingCognitiveTaskBindingSchema.optional(),educationBinding:educationMarkerBindingSchema.optional(),educationStandard:educationStandardSourceSchema.optional(),educationLibrary:educationLibrarySourceSchema.optional(),educationNative:educationNativeDescriptorSchema.optional(),standardCombination:trainingStandardItemSourceSchema.optional(),libraryEntryId:z.string().guid().optional(),privateVersionId:z.string().guid().optional(),assignmentId:text.optional(),instrumentKey:text.optional(),instrumentVersion:text.optional()}).strict().superRefine((source,ctx)=>{
 if(source.cognitiveProfile&&(source.kind!=='COGNITIVE_CONFIG'||!source.assignmentId||source.educationNative||source.educationBinding||source.standardCombination||source.educationStandard||source.educationLibrary||source.privateVersionId||source.libraryEntryId))ctx.addIssue({code:'custom',message:'认知精确配置必须保留独立来源'})
 if(source.educationNative&&(source.privateVersionId||source.libraryEntryId||source.educationStandard||source.educationLibrary||source.standardCombination||source.educationBinding
  ||(source.educationNative.provider==='COGNITIVE_CONFIG'?(source.kind!=='COGNITIVE_CONFIG'||source.id!==source.educationNative.sourceId||!source.assignmentId):!['SJT_AUTHOR_RELEASE','STATIC_SJT_REGISTRY'].includes(source.kind)||source.id!==source.educationNative.sourceId)))ctx.addIssue({code:'custom',message:'教育原生单元必须保留独立原源身份'})
 if(source.educationLibrary&&(source.kind!=='SCALE'||source.libraryEntryId!==source.educationLibrary.entryId||source.privateVersionId||source.standardCombination||source.educationBinding||source.educationStandard))ctx.addIssue({code:'custom',message:'Education library retains its exact approved entry identity'})
 if(source.educationStandard&&(source.kind!=='SCALE'||source.libraryEntryId||source.privateVersionId||source.standardCombination||source.educationBinding))ctx.addIssue({code:'custom',message:'Education Standard retains its independent exact approved source'})
 if(source.standardCombination&&(source.kind!=='SCALE'||source.libraryEntryId||source.privateVersionId||source.id!==source.standardCombination.reference.scaleId))ctx.addIssue({code:'custom',message:'Standard combination must retain its installed Scale identity'})
 if(source.privateVersionId&&(source.kind!=='SCALE'||source.libraryEntryId!==undefined))ctx.addIssue({code:'custom',message:'Private Scale identity cannot alias library or other families'})
 if(source.libraryEntryId&&source.kind!=='SCALE')ctx.addIssue({code:'custom',message:'Library identity is only valid for Scale'})
 if(source.kind==='STATIC_SJT_REGISTRY'?(!z.string().guid().safeParse(source.id).success||source.ownerId!==undefined||!source.instrumentKey||!source.instrumentVersion||source.assignmentId!==undefined):!source.ownerId)
  ctx.addIssue({code:'custom',message:'Exact source identity required'})
})
const unitSchema=z.object({itemId:text,family:z.enum(['SCALE','COGNITIVE','SJT']),source:sourceSchema,
  measurement:z.object({releaseId:z.string().guid(),contentHash:digest,measurementHash:digest}).strict(),referencePolicy:trainingReferencePolicySchema.optional(),report:z.object({releaseId:z.string().guid(),contentHash:digest}).strict().optional(),
  artifact:z.object({formatVersion:z.literal(3),hash:digest}).strict().optional()}).strict()
export const trainingContentSnapshotSchema=z.object({schemaVersion:z.union([z.literal(1),z.literal(2)]),compositeId:text,units:z.array(unitSchema).max(1000),
 educationBinding:educationCompositionBindingSchema.optional(),artifactsRequired:z.boolean().optional()}).strict()
export type TrainingContentSnapshot=z.infer<typeof trainingContentSnapshotSchema>
export const trainingContentAttemptBindingSchema=trainingContentSnapshotSchema.omit({educationBinding:true}).extend({
 attemptId:text,epoch:z.number().int().positive(),publicationHash:digest,educationComposition:educationCompositionRuntimeAnchorSchema.optional(),
}).strict()
export type TrainingContentAttemptBinding=z.infer<typeof trainingContentAttemptBindingSchema>
export const trainingContentAttemptBindingV2Schema=z.object({schemaVersion:z.literal(2),templateHash:digest,publicationHash:digest}).strict()
export type TrainingContentAttemptBindingV2=z.infer<typeof trainingContentAttemptBindingV2Schema>
export const trainingContentBindingTemplateSchema=trainingContentSnapshotSchema.omit({educationBinding:true}).extend({
 publicationHash:digest,educationComposition:educationCompositionRuntimeAnchorSchema.optional(),
}).strict()
export type TrainingContentBindingTemplate=z.infer<typeof trainingContentBindingTemplateSchema>

export const isCompactTrainingContentBindingRef=(value:unknown):value is {schemaVersion:2;templateHash:string;publicationHash?:string}=>
 Boolean(value&&typeof value==='object'&&!Array.isArray(value)&&(value as {schemaVersion?:unknown}).schemaVersion===2&&!('units'in value))

export function expandTrainingContentBindingFromTemplate(
 parent:{id:string;attemptEpoch:number},
 rawTemplate:unknown,
 expectedPublicationHash?:string,
):TrainingContentAttemptBinding|null{
 const parsed=trainingContentBindingTemplateSchema.safeParse(rawTemplate)
 if(!parsed.success)return null
 const tpl=parsed.data
 if(expectedPublicationHash!==undefined&&tpl.publicationHash!==expectedPublicationHash)return null
 return {
  schemaVersion:tpl.schemaVersion,
  compositeId:tpl.compositeId,
  attemptId:parent.id,
  epoch:parent.attemptEpoch,
  publicationHash:tpl.publicationHash,
  units:tpl.units,
  ...(tpl.educationComposition?{educationComposition:tpl.educationComposition}:{}),
  ...(tpl.artifactsRequired!==undefined?{artifactsRequired:tpl.artifactsRequired}:{}),
 }
}

/** Resolves a compact V2 `{ schemaVersion: 2, templateHash, publicationHash }` reference
 * synchronously from the committed `publicTemplates` LRU cache when available.
 * V1 inline bindings and uncached misses return the input unchanged so callers
 * either succeed synchronously or hydrate asynchronously via `resolveTrainingContentBindingParent`. */
export function tryResolveTrainingContentBindingSync<T extends {id:string;attemptEpoch:number;trainingContentBinding:unknown}>(
 parent:T,
 db?:object,
):T{
 const raw=parent.trainingContentBinding
 if(!isCompactTrainingContentBindingRef(raw))return parent
 const parsed=trainingContentAttemptBindingV2Schema.safeParse(raw)
 if(!parsed.success)return parent
 const template=getCachedPublicTemplate(parsed.data.templateHash,'TRAINING_CONTENT_BINDING_PLAN',db)
 if(!template)return parent
 const expanded=expandTrainingContentBindingFromTemplate(parent,template,parsed.data.publicationHash)
 return expanded?{...parent,trainingContentBinding:expanded}:parent
}

/** Async hydrator for cold-cache compact V2 bindings across reads and FINAL paths. */
export async function resolveTrainingContentBindingParent<T extends {id:string;attemptEpoch:number;trainingContentBinding:unknown}>(
 db:Pick<Prisma.TransactionClient,'$queryRaw'>|undefined,
 parent:T,
 templates?:PublicTemplateStore,
):Promise<T>{
 const resolvedSync=tryResolveTrainingContentBindingSync(parent,db)
 if(resolvedSync!==parent)return resolvedSync
 const raw=parent.trainingContentBinding
 if(!isCompactTrainingContentBindingRef(raw))return parent
 const parsed=trainingContentAttemptBindingV2Schema.safeParse(raw)
 if(!parsed.success)return parent
 const store=templates??publicTemplatesForDatabase(db)
 const [loaded]=await store.loadMany([{hash:parsed.data.templateHash,kind:'TRAINING_CONTENT_BINDING_PLAN'}])
 const expanded=expandTrainingContentBindingFromTemplate(parent,loaded,parsed.data.publicationHash)
 return expanded?{...parent,trainingContentBinding:expanded}:parent
}

/** Stores the attempt-independent binding payload once in `assessment_public_templates`
 * and emits the compact `{ schemaVersion: 2, templateHash, publicationHash }` reference alongside
 * the exact expanded canonical hash so downstream receipts and DB triggers keep full parity. */
export async function saveCompactTrainingContentBinding(
 db:Pick<Prisma.TransactionClient,'$queryRaw'>|undefined,
 expandedBinding:TrainingContentAttemptBinding,
 templates?:PublicTemplateStore,
):Promise<{storedBinding:TrainingContentAttemptBindingV2;bindingHash:string;expandedBinding:TrainingContentAttemptBinding}>{
 const bindingHash=canonicalHash(expandedBinding)
 const template:TrainingContentBindingTemplate={
  schemaVersion:expandedBinding.schemaVersion,
  compositeId:expandedBinding.compositeId,
  publicationHash:expandedBinding.publicationHash,
  units:expandedBinding.units,
  ...(expandedBinding.educationComposition?{educationComposition:expandedBinding.educationComposition}:{}),
  ...(expandedBinding.artifactsRequired!==undefined?{artifactsRequired:expandedBinding.artifactsRequired}:{}),
 }
 const store=templates??publicTemplatesForDatabase(db)
 const [templateHash]=await store.saveMany([{kind:'TRAINING_CONTENT_BINDING_PLAN',value:template}])
 return {storedBinding:{schemaVersion:2,templateHash,publicationHash:expandedBinding.publicationHash},bindingHash,expandedBinding}
}
type Unit=TrainingContentSnapshot['units'][number]
/** Ordinary single Scale units: the only units that carry a publish-time
 * static artifact. Education, private, library-education and standard
 * combination units keep their existing v1 paths. */
export const publishedArtifactEligible=(unit:Unit)=>unit.family==='SCALE'&&unit.source.kind==='SCALE'&&!unit.source.standardCombination
  &&!unit.source.privateVersionId&&!unit.source.educationBinding&&!unit.source.educationStandard&&!unit.source.educationLibrary&&!unit.source.educationNative
/** v2 completeness rule (kept outside the schema so .shape/.extend keep working). */
export function assertTrainingSnapshotArtifacts(snapshot:TrainingContentSnapshot){
  if(snapshot.schemaVersion===1){if(snapshot.units.some(unit=>unit.artifact))fail('SNAPSHOT_INVALID');return}
  if(snapshot.educationBinding||snapshot.units.some(unit=>publishedArtifactEligible(unit)!==Boolean(unit.artifact)))fail('SNAPSHOT_INVALID')
}
type Stored=NonNullable<Awaited<ReturnType<typeof getContentRelease>>>
type SourceRow={library_entry_id?:string|null;kind:Unit['source']['kind'];id:string;assignment_id:string|null;owner_id:string|null;measurement_release_id:string|null;instrument_key:string|null;instrument_version:string|null}
class TrainingContentError extends ContentReleaseError { readonly statusCode=409 }
function fail(code:string):never { throw new TrainingContentError('CONTENT_TRAINING_'+code) }

/** Only server-loaded composite items are accepted. Caller must complete existing
 * source access/license/material gates before calling. Existing material grants
 * authorize attachment; library grants are revalidated by the publishing caller. */
export async function prepareTrainingContentSnapshot(db:Prisma.TransactionClient,composite:{id:string;items:any[]},
  resolvedSituational:Map<string,ResolvedSituationalRelease>,purpose:'NEW_ADMINISTRATION'|'HISTORICAL_INTERPRETATION'='NEW_ADMINISTRATION',standardMode:'PREVIEW'|'PUBLISH'='PREVIEW'){
  if(!composite.id||!Array.isArray(composite.items)||composite.items.length>1000)fail('SNAPSHOT_INVALID')
  const items=composite.items.filter(item=>item.type!=='FORM')
  if(items.some(item=>!['SCALE','COGNITIVE','SITUATIONAL'].includes(item.type))||new Set(items.map(item=>item.id)).size!==items.length)fail('SOURCE_INVALID')
  const scaleIds=[...new Set<string>(items.filter(item=>item.type==='SCALE'&&item.standardCombinationSource==null).map(item=>item.scale?.id))]
  const configIds=[...new Set<string>(items.filter(item=>item.type==='COGNITIVE').map(item=>item.cognitiveAssignment?.config?.id))]
  const assignmentIds=[...new Set<string>(items.filter(item=>item.type==='COGNITIVE').map(item=>item.cognitiveAssignment?.id))]
  const sjt=items.filter(item=>item.type==='SITUATIONAL').map(item=>({instrumentKey:item.situationalInstrumentKey,instrumentVersion:item.situationalInstrumentVersion}))
  // The existing resolver prioritizes installed package keys over author rows.
  // Do not invent an author-release identity for a static registry package.
  const staticSjtKeys=new Set(sjt.length?listSituationPackages().map(pkg=>pkg.key):[])
  const staticSjt=new Map<string,Awaited<ReturnType<typeof readStaticSjtMeasurementForStart>>>()
  for(const identity of [...sjt].filter(identity=>staticSjtKeys.has(identity.instrumentKey)).sort((a,b)=>situationalReleaseKey(a).localeCompare(situationalReleaseKey(b)))){
    const key=situationalReleaseKey(identity)
    if(!staticSjt.has(key))staticSjt.set(key,await readStaticSjtMeasurementForStart(db,identity,purpose==='NEW_ADMINISTRATION'?'PUBLISH':'HISTORY'))
  }
  const authorSjt=sjt.filter(identity=>!staticSjtKeys.has(identity.instrumentKey))
  if([...scaleIds,...configIds,...assignmentIds].some(id=>typeof id!=='string'||!id)||sjt.some(identity=>!identity.instrumentKey||!identity.instrumentVersion))fail('SOURCE_INVALID')
  // One bounded source-pointer query. CTEs lock the actual source rows before
  // release locks; no client pointer or default registry selection is consulted.
  const rows=items.length?await db.$queryRaw<SourceRow[]>(Prisma.sql`
    WITH scale_sources AS (SELECT id,creator_id,measurement_release_id,library_entry_id FROM scales
      WHERE id IN (${Prisma.join(scaleIds.length?scaleIds:[''])}) ORDER BY id FOR SHARE),
    cognitive_sources AS (SELECT c.id,a.id AS assignment_id,a.created_by,
        COALESCE(a.measurement_release_id,c.measurement_release_id) AS measurement_release_id
      FROM cognitive_assignments a JOIN cognitive_test_configs c ON c.id=a.config_id
      WHERE a.id IN (${Prisma.join(assignmentIds.length?assignmentIds:[''])})
        AND c.id IN (${Prisma.join(configIds.length?configIds:[''])}) ORDER BY a.id,c.id FOR SHARE OF a,c),
    sjt_sources AS (SELECT id,author_id,measurement_release_id,instrument_key,instrument_version FROM sjt_author_releases
      WHERE ${authorSjt.length?Prisma.join(authorSjt.map(identity=>Prisma.sql`(instrument_key=${identity.instrumentKey} AND instrument_version=${identity.instrumentVersion})`),' OR '):Prisma.sql`FALSE`}
      ORDER BY id FOR SHARE)
    SELECT 'SCALE' AS kind,id,creator_id AS owner_id,measurement_release_id,NULL::text AS instrument_key,NULL::text AS instrument_version,NULL::text AS assignment_id,library_entry_id FROM scale_sources
    UNION ALL SELECT 'COGNITIVE_CONFIG',id,created_by,measurement_release_id,NULL::text,NULL::text,assignment_id,NULL::text FROM cognitive_sources
    UNION ALL SELECT 'SJT_AUTHOR_RELEASE',id,author_id,measurement_release_id,instrument_key,instrument_version,NULL::text,NULL::text FROM sjt_sources`):[]
  const bySource=new Map(rows.map(row=>[`${row.kind}:${row.id}${row.kind==='COGNITIVE_CONFIG'?':'+row.assignment_id:''}`,row]))
  const bySjt=new Map(rows.filter(row=>row.kind==='SJT_AUTHOR_RELEASE').map(row=>[situationalReleaseKey({instrumentKey:row.instrument_key!,instrumentVersion:row.instrument_version!}),row]))
  const releases=new Map<string,Stored>()
  const read=async(id:string)=>{
    let release=releases.get(id)
    if(!release){const loaded=await getContentRelease(db,id,true);if(!loaded)fail('RELEASE_REQUIRED');release=loaded;releases.set(id,release)}
    return release
  }
  for(const {mapping,release} of staticSjt.values()){
    bySjt.set(situationalReleaseKey({instrumentKey:mapping.instrument_key,instrumentVersion:mapping.instrument_version}),
      {kind:'STATIC_SJT_REGISTRY',id:mapping.id,owner_id:null,measurement_release_id:release.releaseId,instrument_key:mapping.instrument_key,instrument_version:mapping.instrument_version,assignment_id:null})
    releases.set(release.releaseId,release)
  }
  // Publication/history snapshot builders keep the original NEW_USE exact-entry
  // check; FROZEN_IDENTITY remains the START attempt-binding path only.
  const libraryScaleIds=[...new Set(items.flatMap(item=>item.type==='SCALE'&&item.scale?.libraryEntryId?[item.scale.id as string]:[]))]
  const libraryScales=libraryScaleIds.length?await db.scale.findMany({where:{id:{in:libraryScaleIds}}}):[]
  const libraryByScale=libraryScales.length?await readLibraryScaleMeasurementSources(db,libraryScales,'NEW_USE'):new Map<string,ExactLibrary>()
  const units:Unit[]=[]
  for(const item of items){
    if(item.standardCombinationSource!=null){
      const standard=await verifyStoredTrainingStandardItem(db,composite,item)
      const derived=standardMode==='PUBLISH'?await materializeStandardCombinationContent(db,standard.resolved.row,standard.resolved.measurement,standard.reference.ownerId)
        :await previewStandardCombinationContent(db,standard.resolved.row,standard.resolved.measurement)
      releases.set(standard.resolved.measurement.releaseId,standard.resolved.measurement)
      for(const [id,release] of derived.releases)releases.set(id,release)
      units.push({itemId:item.id,family:'SCALE',source:{kind:'SCALE',id:item.scaleId,ownerId:item.scale.creatorId,
        standardCombination:{reference:standard.reference,referenceHash:standard.referenceHash}},measurement:standard.reference.measurement,
        referencePolicy:derived.referencePolicy,...(derived.report?{report:derived.report}:{})})
      continue
    }
    const identity=item.type==='SITUATIONAL'?{instrumentKey:item.situationalInstrumentKey,instrumentVersion:item.situationalInstrumentVersion}:null
    const row=item.type==='SCALE'?bySource.get(`SCALE:${item.scale.id}`):item.type==='COGNITIVE'
      ?bySource.get(`COGNITIVE_CONFIG:${item.cognitiveAssignment.config.id}:${item.cognitiveAssignment.id}`):bySjt.get(situationalReleaseKey(identity!))
    if(!row?.measurement_release_id)fail('RELEASE_REQUIRED')
    if(item.type==='SCALE'&&row.owner_id!==item.scale.creatorId)fail('SOURCE_MISMATCH')
    if(item.type==='COGNITIVE'&&row.owner_id!==item.cognitiveAssignment.createdBy)fail('SOURCE_MISMATCH')
    const inherited=(composite as any).personalTrackingInheritedUnits?.find((unit:Unit)=>unit.itemId===item.id) as Unit|undefined
    const release=await read(inherited?.measurement.releaseId??row.measurement_release_id)
    if(release.layer!=='MEASUREMENT'||release.status==='REVOKED'||purpose==='NEW_ADMINISTRATION'&&release.status!=='PUBLISHED')fail('RELEASE_NOT_PUBLISHED')
    const source:Unit['source']={kind:row.kind,id:row.id,...(row.library_entry_id?{libraryEntryId:row.library_entry_id}:{}),...(row.kind==='STATIC_SJT_REGISTRY'?{}:{ownerId:row.owner_id??item.cognitiveAssignment?.createdBy}),
      ...(item.type==='COGNITIVE'?{assignmentId:item.cognitiveAssignment.id,...(readTrainingCognitiveTaskBinding(item.cognitiveAssignment.courseSnapshot)?{cognitiveProfile:readTrainingCognitiveTaskBinding(item.cognitiveAssignment.courseSnapshot)!}:{})}:{}),
      ...(identity?{instrumentKey:identity.instrumentKey,instrumentVersion:identity.instrumentVersion}:{})}
    const original=trainingContentSnapshotSchema.safeParse((composite as any).trainingContentSnapshot)
    const privateId=inherited?.source.privateVersionId??(original.success?original.data.units.find(unit=>unit.itemId===item.id)?.source.privateVersionId:undefined)
    const privateSource=privateId?await readExactPrivateSource(db,release,{...source,privateVersionId:privateId}):null
    if(privateSource)source.privateVersionId=privateId
    let library:ExactLibrary|null=null
    if(source.libraryEntryId){
      const cached=libraryByScale.get(source.id)
      if(cached){
        if(cached.release.releaseId!==release.releaseId||cached.release.contentHash!==release.contentHash
          ||canonicalHash(cached.release.scope)!==canonicalHash(release.scope))fail('SOURCE_MISMATCH')
        library=cached
      }else library=await readExactLibrarySource(db,release,source,'NEW_USE')
    }
    if(!library&&!privateSource)assertScope(release,source)
    if(library&&canonicalHash(item.scale.definition)!==canonicalHash(library.definition))fail('SOURCE_MISMATCH')
    const expected=source.cognitiveProfile?await frozenCognitiveMeasurement(db,release,source,item):projectActualMeasurement(item,release,resolvedSituational,Boolean(library))
    const projected=prepareRelease(expected)
    if(release.family!==expected.family||projected.contentHash!==release.contentHash
      ||canonicalHash(expected.content)!==canonicalHash(release.content))fail('SOURCE_MISMATCH')
    units.push({itemId:item.id,family:release.family,source,measurement:{releaseId:release.releaseId,
      contentHash:release.contentHash,measurementHash:release.content.measurementHash}})
  }
  const snapshot=trainingContentSnapshotSchema.parse({schemaVersion:1,compositeId:composite.id,units})
  return {snapshot,snapshotHash:canonicalHash(snapshot),releases,recheckSourceLicenses:async()=>{for(const receipt of staticSjt.values())await recheckStaticSjtConsumerLicense(db,receipt)}}
}
/** Exact saved scientific identity for both START and historical reports.
 * Current use rights are checked by NEW admission, never this reader. No live
 * profile/report/compiler lookup is needed for an already published unit. */
async function frozenCognitiveMeasurement(db:Prisma.TransactionClient,release:Stored,source:Unit['source'],item?:any,lockBase=true):Promise<ReleaseInput>{
 const pin=source.cognitiveProfile
 if(!pin||source.kind!=='COGNITIVE_CONFIG'||!trainingMeasurementSourceScopeMatches(release,source)||release.layer!=='MEASUREMENT'||release.family!=='COGNITIVE'||release.scope.kind!=='PRIVATE')fail('COGNITIVE_PROFILE_INVALID')
 const artifact=await loadCognitiveProfileArtifact(pin.artifactHash,undefined)
 if(artifact.schemaVersion!==2||canonicalHash(artifact.identity)!==pin.selectedBinding.configurationHash||artifact.identity.configId!==source.id
  ||release.sourceReleaseId!==artifact.identity.measurement.releaseId||release.provenance.profileArtifactHash!==pin.artifactHash
  ||release.provenance.assignmentId!==source.assignmentId||release.provenance.configId!==source.id
  ||release.provenance.profile!==artifact.identity.profile||release.provenance.resolvedConfigHash!==artifact.identity.resolvedConfigHash)fail('COGNITIVE_PROFILE_INVALID')
 const base=await getContentRelease(db,artifact.identity.measurement.releaseId,lockBase)
 if(!base||base.layer!=='MEASUREMENT'||base.family!=='COGNITIVE'||base.contentHash!==artifact.identity.measurement.contentHash)fail('COGNITIVE_PROFILE_INVALID')
 const {report:_,...config}=artifact.resolvedConfig,expected=JSON.parse(JSON.stringify(base.content.executable))
 expected.config=config
 // The published assignment's deterministic envelope bound is already part of
 // its immutable M hash; it is not a profile/report selector on historical read.
 expected.finalMaxTrials=release.content.executable.finalMaxTrials
 if(!Number.isSafeInteger(expected.finalMaxTrials)||expected.finalMaxTrials<1||canonicalHash(expected)!==canonicalHash(release.content.executable)
  ||canonicalHash({...base.content,measurementHash:canonicalHash(expected),executable:expected})!==canonicalHash(release.content))fail('COGNITIVE_PROFILE_INVALID')
 if(item){
  if(canonicalHash(readTrainingCognitiveTaskBinding(item.cognitiveAssignment.courseSnapshot))!==canonicalHash(pin))fail('COGNITIVE_PROFILE_INVALID')
  assertCognitiveAssignmentFreeze(item.cognitiveAssignment,artifact)
 }
 return {layer:'MEASUREMENT',family:'COGNITIVE',key:release.key,version:release.version,scope:release.scope,
  sourceReleaseId:release.sourceReleaseId??undefined,provenance:release.provenance,assetRefs:release.assetRefs,content:release.content}
}
function projectActualMeasurement(item:any,release:Stored,resolvedSituational:Map<string,ResolvedSituationalRelease>,library=false):ReleaseInput{
  let expected:ReleaseInput
    try{
      if(item.type==='SCALE')expected=scaleMeasurementRelease({localId:item.scale.code,version:release.version,
        instrumentVersion:item.scale.instrumentVersion,definition:frozenDatabaseScaleDefinition(item.scale),
        instrumentClass:item.scale.instrumentClass,scope:release.scope,...(library?{presentationMode:libraryPresentationMode(release)}:{})})
      else if(item.type==='COGNITIVE'){
        const assignment=item.cognitiveAssignment,config=assignment.config
        const entry=requireCognitiveRegistryEntry(config.testType,config.engineVersion,config.scoringVersion)
        // Match createCognitiveChild's effective config, never its default profile.
        const effective=entry.configSchema.parse(assignment.resolvedConfigSnapshotEncrypted
          ?decryptCognitivePayload<unknown>(assignment.resolvedConfigSnapshotEncrypted):config.config)
        if(assignment.resolvedConfigSnapshotEncrypted&&(!assignment.resolvedConfigHash||hashResolvedConfig(effective)!==assignment.resolvedConfigHash))fail('COGNITIVE_PROFILE_INVALID')
        expected=cognitiveMeasurementRelease({localId:config.testType,version:release.version,testType:config.testType,
          configVersion:config.configVersion,engineVersion:config.engineVersion,scoringVersion:config.scoringVersion,
          config:effective,scope:release.scope})
      }else{
        const identity={instrumentKey:item.situationalInstrumentKey,instrumentVersion:item.situationalInstrumentVersion}
        const resolved=resolvedSituational.get(situationalReleaseKey(identity)),pkg=resolved?.situationPackage
        if(!pkg||pkg.key!==identity.instrumentKey||pkg.instrumentVersion!==identity.instrumentVersion)fail('SJT_SOURCE_INVALID')
        expected=sjtMeasurementRelease({localId:pkg.key,version:release.version,instrumentVersion:pkg.instrumentVersion,
          definition:pkg.definition,onlineProtocol:pkg.online,scope:release.scope})
      }
    }catch(error){if(error instanceof ContentReleaseError&&error.code.startsWith('CONTENT_TRAINING_'))throw error;fail('SOURCE_INVALID')}
  return expected
}
export function trainingMeasurementSourceScopeMatches(release:Stored,source:Unit['source']){
 if(source.libraryEntryId||source.standardCombination||source.educationStandard)return false // Requires the database-backed exact adapter below.
 const scope=release.scope
 if(release.provenance?.sourceKind==='STATIC_SJT_REGISTRY'&&source.kind!=='STATIC_SJT_REGISTRY')return false
 if(source.kind==='STATIC_SJT_REGISTRY')return release.layer==='MEASUREMENT'&&release.family==='SJT'&&scope.kind==='PLATFORM'&&scope.ownerId===undefined&&source.ownerId===undefined
  &&release.provenance.sourceKind==='STATIC_SJT_REGISTRY'&&release.provenance.mappingId===source.id
  &&release.provenance.instrumentKey===source.instrumentKey&&release.provenance.instrumentVersion===source.instrumentVersion
  &&release.content.instrumentVersion===source.instrumentVersion&&digest.safeParse(release.provenance.contentDigest).success
 if(scope.kind==='SHARED'||!source.ownerId)return false
 const resourceId=source.kind==='COGNITIVE_CONFIG'?source.assignmentId:source.id
 return scope.kind!=='PRIVATE'||scope.product==='TRAINING'&&scope.ownerId===source.ownerId&&scope.resourceId===resourceId
}
function libraryPresentationMode(release:Stored):'ALL_AT_ONCE'|'ONE_BY_ONE'|'RUNNER_DEFAULT'{
 if(release.layer!=='MEASUREMENT')fail('SOURCE_MISMATCH')
 const mode=release.content.executable.presentationMode
 if(mode!=='ALL_AT_ONCE'&&mode!=='ONE_BY_ONE'&&mode!=='RUNNER_DEFAULT')fail('SOURCE_MISMATCH')
 return mode
}
type ExactLibrary=Awaited<ReturnType<typeof readLibraryScaleMeasurementSource>>
async function readExactLibrarySource(db:Prisma.TransactionClient,release:Stored,source:Unit['source'],purpose:'NEW_USE'|'FROZEN_IDENTITY'){
 return (await loadExactLibrarySources(db,[{release,source}],purpose)).get(source.id)!
}
/** Same exact wrapper checks for many library units with one locked read per table. */
export async function loadExactLibrarySources(db:Prisma.TransactionClient,requests:ReadonlyArray<{release:Stored;source:Unit['source']}>,purpose:'NEW_USE'|'FROZEN_IDENTITY'){
 const result=new Map<string,ExactLibrary>()
 if(!requests.length)return result
 for(const {source} of requests)if(source.kind!=='SCALE'||!source.libraryEntryId)fail('SCOPE_DENIED')
 const scaleIds=[...new Set(requests.map(({source})=>source.id))]
 const scales=await db.scale.findMany({where:{id:{in:scaleIds}}})
 const byId=new Map(scales.map(scale=>[scale.id,scale]))
 const ordered:typeof scales=[]
 for(const {source} of requests){
  const scale=byId.get(source.id)
  if(!scale||scale.libraryEntryId!==source.libraryEntryId||scale.creatorId!==source.ownerId)fail('SCOPE_DENIED')
  if(!ordered.some(row=>row.id===scale.id))ordered.push(scale)
 }
 const exacts=await readLibraryScaleMeasurementSources(db,ordered,purpose)
 for(const {release,source} of requests){
  const exact=exacts.get(source.id)
  if(!exact||exact.release.releaseId!==release.releaseId||exact.release.contentHash!==release.contentHash
    ||canonicalHash(exact.release.scope)!==canonicalHash(release.scope))fail('SOURCE_MISMATCH')
  result.set(source.id,exact)
 }
 return result
}
/** Frozen consumers validate the real platform wrapper, never a client-provided
 * entry marker or a widened PRIVATE scope. Their existing lifecycle/stop policy
 * remains at each collection or historical-report boundary. */
export async function trainingMeasurementSourceScopeMatchesForConsumer(db:Prisma.TransactionClient,release:Stored,source:Unit['source'],context?:{compositeId:string;ownerId:string;itemId:string;educationComposition?:EducationCompositionRuntimeAnchor}){
 if(source.educationNative&&!context?.educationComposition)return false
 if(context?.educationComposition){
  // The caller verified this immutable attempt's parent header once for the
  // batch. DB containment and immutability bind each unit to that publication.
  if(source.educationStandard||source.educationLibrary||source.educationNative){
   if(release.layer!=='MEASUREMENT')return false
   await assertCompositionPublicContent(db,{...context,measurementOnly:true,unit:{itemId:context.itemId,family:release.family,source,measurement:{releaseId:release.releaseId,contentHash:release.contentHash,measurementHash:release.content.measurementHash}},release})
   return true
  }
  const origin=context.educationComposition.origin,scope=release.scope
  return source.kind==='SCALE'&&Boolean(source.privateVersionId)&&!source.libraryEntryId&&!source.educationBinding&&!source.standardCombination
   &&source.ownerId===origin.ownerUserId&&context.ownerId===origin.ownerUserId
   &&scope.kind==='PRIVATE'&&scope.product===origin.entry&&scope.ownerId===origin.ownerUserId&&scope.resourceId===source.privateVersionId
 }
 if(source.standardCombination){
  if(!context||release.layer!=='MEASUREMENT')fail('SCOPE_DENIED')
  const exact=await readTrainingStandardContentIdentity(db,{itemId:context.itemId,family:'SCALE',source,measurement:{releaseId:release.releaseId,contentHash:release.contentHash,measurementHash:release.content.measurementHash}},context)
  return exact.measurement.releaseId===release.releaseId&&exact.measurement.contentHash===release.contentHash
 }
 if(source.privateVersionId){
  const exact=await readExactPrivateSource(db,release,source)
  if(source.educationBinding){
   if(!context)fail('SCOPE_DENIED')
   const proof=await readEducationMarkerSource(db,source.educationBinding,context)
   if(proof.binding.product!==exact.version.entry||proof.binding.organizationId!==exact.version.organizationId||proof.binding.ownerId!==exact.version.ownerUserId)fail('SCOPE_DENIED')
  }
  return true
 }
 if(source.cognitiveProfile){await frozenCognitiveMeasurement(db,release,source);return trainingMeasurementSourceScopeMatches(release,source)}
 if(!source.libraryEntryId)return trainingMeasurementSourceScopeMatches(release,source)
 await readExactLibrarySource(db,release,source,'FROZEN_IDENTITY')
 return true
}
async function readExactPrivateSource(db:Prisma.TransactionClient,release:Stored,source:Unit['source']){
 if(source.kind!=='SCALE'||!source.privateVersionId||source.libraryEntryId)fail('SCOPE_DENIED')
 const scale=await db.scale.findUnique({where:{id:source.id}})
 if(!scale||scale.creatorId!==source.ownerId)fail('SCOPE_DENIED')
 const identity=await readPrivateRuntimeScaleSource(db,scale,source.privateVersionId)
 if(identity.release.releaseId!==release.releaseId||identity.release.contentHash!==release.contentHash
  ||canonicalHash(identity.release.scope)!==canonicalHash(release.scope))fail('SOURCE_MISMATCH')
 return identity
}
function assertScope(release:Stored,source:Unit['source']){
 if(!trainingMeasurementSourceScopeMatches(release,source))fail('SCOPE_DENIED')
}

/** New START binds exact publication pointers. Historical null/null remains
 * legacy; recovery uses the already stored attempt binding, never this selector. */
export function educationCompositionSlotPresentation(binding: NonNullable<TrainingContentSnapshot['educationBinding']>) {
  const presentation=new Map<string,EducationSlotPresentation>(),orderedSlots:string[]=binding.context?['form-section:'+binding.context.sectionId]:[]
  if(binding.context){
    const id=binding.context.sectionId
    presentation.set('form-section:'+id,{blockId:id})
  }
  for(const block of binding.manifest){
    const prefix=block.kind==='SCALE'?'scale:':block.kind==='COGNITIVE'?'cognitive:':'situational:'
    const keys=block.kind!=='FORM'?block.itemIds.map(id=>prefix+id):block.sectionIds.map(id=>'form-section:'+id)
    const instruction=[block.instruction,block.sourceInstruction].filter(Boolean).join('\n\n')
    for(const [index,key] of keys.entries()){
      orderedSlots.push(key);presentation.set(key,{blockId:block.blockId,...(index===0&&instruction?{instruction}:{})})
    }
  }
  return {order:new Map(orderedSlots.map((key,index)=>[key,index])),presentation}
}

export async function prepareTrainingContentAttemptBinding(db:Prisma.TransactionClient,input:{compositeId:string;attemptId:string;epoch:number;snapshot:unknown;snapshotHash:string|null|undefined;scaleArtifacts?:Map<string,PublishedScaleArtifact>;prefetchedReleases?:Map<string,import('../measurement-content/repository').StoredRelease>;composite:{id:string;createdBy?:string|null;items:any[]};resolvedSituational:Map<string,ResolvedSituationalRelease>;educationComposition?:EducationCompositionPolicyBinding;exactStandardSources?:Map<string,ExactStandardScaleRuntimeInput>}){
  if(input.snapshot==null&&input.snapshotHash==null)return null
  if(!input.snapshot||!input.snapshotHash)fail('SNAPSHOT_INVALID')
  const parsed=trainingContentSnapshotSchema.safeParse(input.snapshot)
  if(!parsed.success)fail('SNAPSHOT_INVALID')
  const snapshot=parsed.data
  assertTrainingSnapshotArtifacts(snapshot)
  if(snapshot.compositeId!==input.compositeId||(!input.educationComposition&&canonicalHash(snapshot)!==input.snapshotHash)
    ||new Set(snapshot.units.map(unit=>unit.itemId)).size!==snapshot.units.length||!input.attemptId||!Number.isSafeInteger(input.epoch)||input.epoch<1)fail('SNAPSHOT_INVALID')
  if(input.composite.id!==input.compositeId||input.composite.items.length>1000)fail('SNAPSHOT_INVALID')
  if(snapshot.educationBinding||input.educationComposition){
    const anchor=educationCompositionRuntimeAnchorSchema.parse({origin:input.educationComposition?.origin,manifestHash:input.educationComposition?.manifestHash})
    if(!snapshot.educationBinding||anchor.manifestHash!==input.snapshotHash||input.composite.createdBy!==anchor.origin.ownerUserId
      ||canonicalHash(snapshot.educationBinding.origin)!==canonicalHash(anchor.origin))fail('SNAPSHOT_INVALID')
    const measurementItems=input.composite.items.filter(item=>item.type!=='FORM')
    const examinerMode=anchor.origin.entry==='SCHOOL' && anchor.origin.variantKey==='STUDENT:TEACHER_REPORT'
    const observerConfigIds=examinerMode ? snapshot.units.flatMap(unit=>{
      const native=unit.source.educationNative
      return native?.provider==='COGNITIVE_CONFIG' && native.artifactHash && native.selectedBinding ? [native.sourceId] : []
    }) : []
    const examinerConfigs=new Set(observerConfigIds.length ? (await db.cognitiveTestConfig.findMany({where:{id:{in:observerConfigIds}},
      select:{id:true,testType:true,engineVersion:true,scoringVersion:true,configVersion:true,config:true}})).filter(config=>
        reviewedOralIdentity(config)||isCognitiveAbilitySchoolExaminerConfig({...config,configJson:config.config})).map(config=>config.id) : [])
    if(measurementItems.length!==snapshot.units.length||snapshot.units.some(unit=>{
      const native=unit.source.educationNative
      const examinerUnit=native?.provider==='COGNITIVE_CONFIG' && Boolean(native.artifactHash && native.selectedBinding) && examinerConfigs.has(native.sourceId)
      if(native)return (!anchor.origin.variantKey.endsWith(':SELF')&&!examinerUnit)||!measurementItems.some(item=>item.id===unit.itemId&&(
       native.provider==='COGNITIVE_CONFIG'?unit.family==='COGNITIVE'&&item.type==='COGNITIVE'&&item.cognitiveAssignmentId===unit.source.assignmentId&&item.cognitiveAssignment?.configId===native.sourceId
        &&item.cognitiveAssignment.profile===native.profile&&item.cognitiveAssignment.profileDefinitionVersion===native.profileDefinitionVersion&&item.cognitiveAssignment.resolvedConfigHash===native.resolvedConfigHash&&item.cognitiveAssignment.resolvedReportSnapshotEncrypted:
        unit.family==='SJT'&&item.type==='SITUATIONAL'&&item.situationalInstrumentKey===unit.source.instrumentKey&&item.situationalInstrumentVersion===unit.source.instrumentVersion))
      return unit.family!=='SCALE'||unit.source.kind!=='SCALE'
       ||(!unit.source.educationStandard&&!unit.source.educationLibrary&&(unit.source.ownerId!==anchor.origin.ownerUserId||!unit.source.privateVersionId))
       ||!measurementItems.some(item=>item.id===unit.itemId&&item.type==='SCALE'&&item.scaleId===unit.source.id)
    }))fail('SOURCE_MISMATCH')
    // Admission supplied this anchor from the existing transaction-bound START
    // proof; the loaded source is sealed under its publication SHARE lock.
    // Do not recompile/rehash definitions or pretend a leaf has a single-Scale
    // registry wrapper. Native runtime freezing still occurs once per child.
    const binding=trainingContentAttemptBindingSchema.parse({schemaVersion:1,compositeId:input.compositeId,attemptId:input.attemptId,
      epoch:input.epoch,publicationHash:input.snapshotHash,units:snapshot.units,educationComposition:anchor})
    const {order,presentation}=educationCompositionSlotPresentation(snapshot.educationBinding)
    return {binding,bindingHash:canonicalHash(binding),educationUnitOrder:order,
      educationUnitPresentation:presentation,recheckSourceLicenses:async()=>{}}
  }
  const actualItems=input.composite.items.filter(item=>item.type!=='FORM')
  const itemsById=new Map<string,any>(actualItems.map(item=>[item.id,item]))
  if(actualItems.length!==snapshot.units.length||itemsById.size!==actualItems.length)fail('SOURCE_MISMATCH')
  const releases=new Map<string,Stored>(),staticReceipts:Array<Awaited<ReturnType<typeof readStaticSjtMeasurementForStart>>>=[]
  // START binds by the publication digest: one unlocked batch read. Release
  // rows are content-immutable (DB trigger); the only runtime status change is
  // PUBLISHED->RETIRED, which must not block new STARTs (REVOKED still fails).
  // Each row's stored digest is re-verified on decode.
  const releaseIds=snapshot.units.filter(unit=>!unit.source.standardCombination&&unit.source.kind!=='STATIC_SJT_REGISTRY').map(unit=>unit.measurement.releaseId)
  const prefetched=input.prefetchedReleases&&releaseIds.every(id=>!id||input.prefetchedReleases!.has(id))
    ?input.prefetchedReleases
    :await getContentReleaseBatch(db,releaseIds,false)
  const libraryRequests=snapshot.units.flatMap(unit=>{
    if(!unit.source.libraryEntryId||unit.source.standardCombination)return []
    const release=prefetched.get(unit.measurement.releaseId)
    return release?[{release,source:unit.source}]:[]
  })
  const libraryExacts=await loadExactLibrarySources(db,libraryRequests,'FROZEN_IDENTITY')
  for(const unit of snapshot.units){
    const item=itemsById.get(unit.itemId)
    if(!item||({SCALE:'SCALE',COGNITIVE:'COGNITIVE',SITUATIONAL:'SJT'} as Record<string,string>)[item.type]!==unit.family)fail('SOURCE_MISMATCH')
    if(item.type==='SCALE'&&(unit.source.kind!=='SCALE'||unit.source.id!==item.scale?.id||unit.source.ownerId!==item.scale?.creatorId))fail('SOURCE_MISMATCH')
    if(item.type==='COGNITIVE'&&(unit.source.kind!=='COGNITIVE_CONFIG'||unit.source.id!==item.cognitiveAssignment?.config?.id
      ||unit.source.assignmentId!==item.cognitiveAssignment?.id||unit.source.ownerId!==item.cognitiveAssignment?.createdBy))fail('SOURCE_MISMATCH')
    if(item.type==='SITUATIONAL'&&(!['SJT_AUTHOR_RELEASE','STATIC_SJT_REGISTRY'].includes(unit.source.kind)||unit.source.instrumentKey!==item.situationalInstrumentKey
      ||unit.source.instrumentVersion!==item.situationalInstrumentVersion))fail('SOURCE_MISMATCH')
    if(item.type==='COGNITIVE'&&canonicalHash(unit.source.cognitiveProfile??null)!==canonicalHash(readTrainingCognitiveTaskBinding(item.cognitiveAssignment.courseSnapshot)))fail('COGNITIVE_PROFILE_INVALID')
    if(unit.source.standardCombination){
      if(!item.standardCombinationSource||canonicalHash(item.standardCombinationSource)!==canonicalHash(unit.source.standardCombination))fail('SOURCE_MISMATCH')
      const standard=await verifyStoredTrainingStandardItem(db,input.composite,item,'COLLECTION')
      if(canonicalHash(standard.reference.measurement)!==canonicalHash(unit.measurement))fail('SOURCE_MISMATCH')
      if(input.exactStandardSources&&standard.resolved.row.snapshot.effectiveDisclosure){
        input.exactStandardSources.set(unit.itemId,exactStandardScaleRuntimeInput(standard.resolved.row.snapshot))
      }
      releases.set(standard.resolved.measurement.releaseId,standard.resolved.measurement)
      continue
    }
    if(unit.source.kind==='STATIC_SJT_REGISTRY'&&!releases.has(unit.measurement.releaseId)){
      const current=await readStaticSjtMeasurementForStart(db,{instrumentKey:unit.source.instrumentKey!,instrumentVersion:unit.source.instrumentVersion!})
      if(current.mapping.id!==unit.source.id||current.release.releaseId!==unit.measurement.releaseId)fail('SOURCE_MISMATCH')
      releases.set(current.release.releaseId,current.release);staticReceipts.push(current)
    }
    let release=releases.get(unit.measurement.releaseId)??prefetched.get(unit.measurement.releaseId)
    if(!release){const loaded=await getContentRelease(db,unit.measurement.releaseId,false);if(!loaded)fail('RELEASE_REQUIRED');release=loaded}
    releases.set(release.releaseId,release)
    if(release.layer!=='MEASUREMENT'||release.family!==unit.family||release.status==='REVOKED'
      ||release.contentHash!==unit.measurement.contentHash||release.content.measurementHash!==unit.measurement.measurementHash)fail('BINDING_INVALID')
    const library=unit.source.libraryEntryId?(libraryExacts.get(unit.source.id)??await readExactLibrarySource(db,release,unit.source,'FROZEN_IDENTITY')):null
    const privateSource=unit.source.privateVersionId?await readExactPrivateSource(db,release,unit.source):null
    if(privateSource){
      if(unit.source.educationBinding){
       const exact=await readEducationMarkerSource(db,unit.source.educationBinding,{compositeId:input.compositeId,itemId:unit.itemId,ownerId:input.composite.createdBy!},'NEW_USE')
       if(exact.binding.product!==privateSource.version.entry||exact.binding.organizationId!==privateSource.version.organizationId||exact.binding.ownerId!==privateSource.version.ownerUserId)fail('SCOPE_DENIED')
      }else await assertPrivateRuntimeCompositeIdentity(db,input.compositeId,unit.source.id,unit.source.privateVersionId!)
    }
    if(!library&&!privateSource)assertScope(release,unit.source)
    if((library||privateSource)&&canonicalHash(item.scale.definition)!==canonicalHash((library??privateSource)!.definition))fail('SOURCE_MISMATCH')
    // A verified publish-time artifact is hash-bound to this exact release, so
    // the live Scale row is not re-projected (published content stays frozen).
    const artifact=item.type==='SCALE'?input.scaleArtifacts?.get(unit.itemId):undefined
    if(artifact){if(artifact.release.releaseId!==release.releaseId||artifact.release.contentHash!==release.contentHash)fail('BINDING_INVALID');continue}
    const expected=unit.source.cognitiveProfile?await frozenCognitiveMeasurement(db,release,unit.source,item,false):projectActualMeasurement(item,release,input.resolvedSituational,Boolean(library||privateSource))
    if(expected.family!==unit.family||prepareRelease(expected).contentHash!==unit.measurement.contentHash
      ||canonicalHash(expected.content)!==canonicalHash(release.content))fail('SOURCE_MISMATCH')
  }
  for(const unit of snapshot.units)if(unit.report){
    if(!input.composite.createdBy)fail('REPORT_SELECTION_INVALID')
    await validateTrainingReportPointer(db,{unit,compositeId:input.compositeId,ownerId:input.composite.createdBy,
      reportReleaseId:unit.report.releaseId,contentHash:unit.report.contentHash,publication:false,releases})
  }
  const binding={schemaVersion:1 as const,compositeId:input.compositeId,attemptId:input.attemptId,epoch:input.epoch,
    publicationHash:input.snapshotHash,units:snapshot.units,...(snapshot.artifactsRequired?{artifactsRequired:snapshot.artifactsRequired}:{})}
  return {binding,bindingHash:canonicalHash(binding),recheckSourceLicenses:async()=>{for(const receipt of staticReceipts)await recheckStaticSjtConsumerLicense(db,receipt)}}
}

/** START only: the verified static artifact per eligible SCALE item, from a v2
 * snapshot's unit.artifact or a v1 publication's insert-only legacy map. Units
 * without one keep today's live-compile path. Missing or tampered artifacts
 * fail closed; never re-derived from the live Scale row. */
export async function resolveTrainingScaleArtifacts(db:Prisma.TransactionClient,input:{compositeId:string;snapshot:unknown;snapshotHash:string|null|undefined;educationComposition?:unknown;legacyArtifactMap?:Map<string,import('./training-legacy-scale-artifacts').LegacyScaleArtifactRow>}):Promise<Map<string,PublishedScaleArtifact>>{
  const out=new Map<string,PublishedScaleArtifact>()
  if(input.snapshot==null||!input.snapshotHash)return out
  const parsed=trainingContentSnapshotSchema.safeParse(input.snapshot)
  if(!parsed.success)fail('SNAPSHOT_INVALID')
  const snapshot=parsed.data
  if(snapshot.compositeId!==input.compositeId||(!input.educationComposition&&canonicalHash(snapshot)!==input.snapshotHash))return out
  const refs=new Map<string,string>()
  const units=new Map(snapshot.units.map(unit=>[unit.itemId,unit]))
  const eligibleUnits=snapshot.units.filter(publishedArtifactEligible)
  const targetScaleUnits=snapshot.units.filter(unit=>unit.family==='SCALE'&&unit.source.kind==='SCALE')
  if(snapshot.schemaVersion===2){
    for(const unit of snapshot.units)if(unit.artifact)refs.set(unit.itemId,unit.artifact.hash)
    if(eligibleUnits.some(unit=>!refs.has(unit.itemId)))fail('BINDING_INVALID')
  }
  const needsLegacyLookup=snapshot.schemaVersion===1||snapshot.units.some(unit=>unit.family==='SCALE'&&unit.source.kind==='SCALE'&&!unit.artifact)
  if(needsLegacyLookup&&typeof (db as any).$queryRaw==='function'){
    const rows=input.legacyArtifactMap??await loadLegacyScaleArtifactMap(db,input.compositeId,input.snapshotHash)
    if(rows.size>0){
      for(const row of rows.values()){
        const unit=units.get(row.itemId)
        if(!unit||unit.family!=='SCALE'||unit.source.kind!=='SCALE'||row.releaseId!==unit.measurement.releaseId||row.contentHash!==unit.measurement.contentHash)fail('BINDING_INVALID')
        if(!refs.has(row.itemId))refs.set(row.itemId,row.artifact.hash)
      }
      if(targetScaleUnits.some(unit=>!refs.has(unit.itemId)))fail('BINDING_INVALID')
    }
  }
  if(snapshot.schemaVersion===1&&snapshot.artifactsRequired&&targetScaleUnits.some(unit=>!refs.has(unit.itemId)))fail('BINDING_INVALID')
  if(refs.size===0){
    if((snapshot.schemaVersion===2&&eligibleUnits.length>0)||(snapshot.schemaVersion===1&&snapshot.artifactsRequired&&targetScaleUnits.length>0))fail('BINDING_INVALID')
    return out
  }
  let loaded:Map<string,PublishedScaleArtifact>
  try{loaded=await loadPublishedScaleArtifacts(db,[...refs.values()])}catch{fail('BINDING_INVALID')}
  for(const [itemId,hash] of refs){
    const artifact=loaded!.get(hash),unit=units.get(itemId)!
    if(!artifact||artifact.release.releaseId!==unit.measurement.releaseId||artifact.release.contentHash!==unit.measurement.contentHash)fail('BINDING_INVALID')
    out.set(itemId,artifact)
  }
  return out
}

export async function appendLegacyScaleArtifactBinding(
  db:Prisma.TransactionClient,
  input:{compositeId:string;publicationHash:string;itemId:string;built:ReturnType<typeof buildPublishedScaleArtifact>;releaseId:string;contentHash:string},
):Promise<PublishedScaleArtifactRef>{
  const ref=await appendPublishedScaleArtifact(db,input.built)
  if(typeof (db as any).$executeRaw==='function'){
    await db.$executeRaw(Prisma.sql`INSERT INTO training_legacy_scale_artifacts
      (composite_assessment_id, publication_hash, item_id, artifact_hash, release_id, content_hash)
      VALUES (${input.compositeId}, ${input.publicationHash}, ${input.itemId}, ${ref.hash}, ${input.releaseId}, ${input.contentHash})
      ON CONFLICT DO NOTHING`)
  }
  return ref
}

/** Builds the format-3 static artifact for one SCALE unit from the live scale
 * or approved standard combination row, or returns a drift reason when that row
 * no longer reproduces the unit's pinned releaseId/contentHash. */
export async function buildScaleUnitArtifact(db:Prisma.TransactionClient,item:any,unit:Unit,release:Stored|null|undefined){
  if(!item||item.type!=='SCALE'||item.scale?.id!==unit.source.id)return 'SOURCE_ITEM_MISMATCH' as const
  if(!release||release.releaseId!==unit.measurement.releaseId||release.contentHash!==unit.measurement.contentHash)return 'RELEASE_MISMATCH' as const
  if(unit.source.standardCombination){
    const marker=decodeTrainingStandardItemSource(unit.source.standardCombination)
    const exact=await readCurrentStandardCombination(db,marker.reference.combination)
    if(exact.measurement.releaseId!==release.releaseId||exact.measurement.contentHash!==release.contentHash)return 'RELEASE_MISMATCH' as const
    return buildPublishedScaleArtifact({instrumentKey:exact.row.snapshot.toolKey,instrumentVersion:exact.row.snapshot.instrumentVersion,
      definition:exact.row.snapshot.definition,instruction:frozenTripletInstruction(exact.row.snapshot),
      release:{releaseId:release.releaseId,contentHash:release.contentHash}})
  }
  const definition=frozenDatabaseScaleDefinition(item.scale)
  const projected=prepareRelease(scaleMeasurementRelease({localId:item.scale.code,version:release.version,instrumentVersion:item.scale.instrumentVersion,
    definition,instrumentClass:item.scale.instrumentClass,scope:release.scope,...(unit.source.libraryEntryId?{presentationMode:libraryPresentationMode(release)}:{})}))
  if(projected.contentHash!==release.contentHash)return 'CONTENT_HASH_DRIFT' as const
  return buildPublishedScaleArtifact({instrumentKey:item.scale.code,instrumentVersion:item.scale.instrumentVersion,definition,
    instruction:resolveFrozenScaleInstructionForScale(item.scale),release:{releaseId:release.releaseId,contentHash:release.contentHash},
    ...(unit.source.libraryEntryId?{measurementPresentation:await freezeLibraryScalePresentation(db,item.scale,definition)}:{})})
}

export async function attachLegacyScaleArtifactsForSnapshot(
  db:Prisma.TransactionClient,
  composite:{id:string;items:any[]},
  snapshot:TrainingContentSnapshot,
  snapshotHash:string,
  releases:Map<string,Stored>,
  startUnits?:PublishedStartScale[],
):Promise<void>{
  if(typeof (db as any).$queryRaw!=='function'||typeof (db as any).$executeRaw!=='function')return
  const items=new Map(composite.items.map((item:any)=>[item.id,item]))
  for(const unit of snapshot.units){
    if(unit.family!=='SCALE'||unit.source.kind!=='SCALE'||unit.artifact)continue
    const built=await buildScaleUnitArtifact(db,items.get(unit.itemId),unit,releases.get(unit.measurement.releaseId))
    if(typeof built==='string')fail('SOURCE_MISMATCH')
    startUnits?.push({itemId:unit.itemId,scale:items.get(unit.itemId).scale,artifact:built.artifact})
    await appendLegacyScaleArtifactBinding(db,{compositeId:composite.id,publicationHash:snapshotHash,itemId:unit.itemId,
      built,releaseId:unit.measurement.releaseId,contentHash:unit.measurement.contentHash})
  }
}

/** Publish only (never preview or historical reads): compile each ordinary
 * Scale unit's static runtime once, verify it projects to the exact published
 * release, append it content-addressed in the publishing transaction, and emit
 * a schemaVersion 2 snapshot. A code-package Scale is frozen at publish. */
export async function attachPublishedScaleArtifacts(db:Prisma.TransactionClient,composite:{id:string;items:any[]},
  content:{snapshot:TrainingContentSnapshot;releases:Map<string,Stored>},publishOrdinaryStartPlans=false){
  const {snapshot}=content
  const startUnits:PublishedStartScale[]|undefined=publishOrdinaryStartPlans?[]:undefined
  if(snapshot.schemaVersion!==1)return {snapshot,snapshotHash:canonicalHash(snapshot)}
  const hasEligible=snapshot.units.some(publishedArtifactEligible)
  const hasTargetScale=snapshot.units.some(unit=>unit.family==='SCALE'&&unit.source.kind==='SCALE')
  if(snapshot.educationBinding||!hasEligible){
    if(!hasTargetScale)return {snapshot,snapshotHash:canonicalHash(snapshot)}
    const next=trainingContentSnapshotSchema.parse({...snapshot,artifactsRequired:true})
    const snapshotHash=canonicalHash(next)
    await attachLegacyScaleArtifactsForSnapshot(db,composite,next,snapshotHash,content.releases,startUnits)
    if(startUnits?.length===composite.items.length)await appendPublishedStartPlans(db,startUnits)
    return {snapshot:next,snapshotHash}
  }
  const items=new Map(composite.items.map((item:any)=>[item.id,item]))
  const units:Unit[]=[]
  for(const unit of snapshot.units){
    if(!publishedArtifactEligible(unit)){units.push(unit);continue}
    const built=await buildScaleUnitArtifact(db,items.get(unit.itemId),unit,content.releases.get(unit.measurement.releaseId))
    if(typeof built==='string')fail('SOURCE_MISMATCH')
    startUnits?.push({itemId:unit.itemId,scale:items.get(unit.itemId).scale,artifact:built.artifact})
    units.push({...unit,artifact:await appendPublishedScaleArtifact(db,built)})
  }
  const next=trainingContentSnapshotSchema.parse({...snapshot,schemaVersion:2,units})
  assertTrainingSnapshotArtifacts(next)
  const snapshotHash=canonicalHash(next)
  await attachLegacyScaleArtifactsForSnapshot(db,composite,next,snapshotHash,content.releases,startUnits)
  if(startUnits?.length===composite.items.length)await appendPublishedStartPlans(db,startUnits)
  return {snapshot:next,snapshotHash}
}
