import { teachingEvaluationAdmission } from '../form/teaching-evaluation'
import {readSealedCompositionContent} from '../education-tools/private-tool.composition-content'
import {lockEducationNativeSourceIds} from '../education-tools/native-source.locks'
import {educationNativeDescriptorSchema} from '../education-tools/native-source.contracts'
import {educationBlockPublicSource} from '../education-tools/public-source.identity'
import {assertEducationCognitiveOriginalUse} from '../education-tools/native-source.cognitive'
import {isStudentComposition,validStudentCompositionPolicy} from '../huiteacher/studentComposition.policy'
import {studentEvaluationTrackConfigSql} from '../huiteacher/studentCompositionResource'
import {Prisma} from '@prisma/client'
import {prisma} from '../../config/database'
import {BoundedTtlCache,START_READ_CACHE_MAX_ENTRIES,START_READ_CACHE_TTL_MS} from '../composite/start-read-cache'
import {z} from 'zod'
import {canonicalHash} from '../assessment-runtime/canonical'
import {authorizePrivateTool} from '../education-tools/private-tool.access'
import {privateToolFail} from '../education-tools/private-tool.contracts'
import {readEducationPublicUse} from '../education-tools/public-source.catalog'
import {educationPublicSourceKey} from '../education-tools/public-source.identity'
import {readEducationPublicSourceHeaders} from '../education-tools/public-source.headers'
import {assertEducationLibraryHeaders} from '../education-tools/library-source.catalog'
import {assertEducationLibraryUses,lockEducationLibraryUses,type LockedEducationLibraryUses} from '../education-tools/library-source.use'
import type {PrivateToolContext} from '../education-tools/private-tool.contracts'
import {educationCompositionKey,educationCompositionPolicyBindingSchema,educationCompositionRuntimeAnchorSchema,educationCompositionVariant,matchesEducationCompositionRespondent,
 type EducationCompositionRuntimeAnchor} from '../education-tools/private-tool.composition-contracts'
import {assertScaleLibraryCollectionAllowed} from '../scale-library-governance/collection-guard'
import {issueVerifiedEducationStart} from './education-start-context'
import type {RunResourcePolicy} from './resourceAuthority'
import {readSelectedSourceBindings,type SelectedSourceBindings} from '../education-tools/selected-source-binding'
import {assertSchoolCompositionGroupIdentity} from '../education-tools/school-private-group-source'

type Tx=Prisma.TransactionClient
export const schoolSelfGroupAssignmentSql=(track:Prisma.Sql,assignment:Prisma.Sql)=>Prisma.sql`(
 ${assignment}.analysis_mode='COHORT_AGGREGATE'
 AND ((${assignment}.subject_role='STUDENT' AND ${assignment}.respondent_role='STUDENT'
   AND ${track}.resource_key LIKE 'education-composition:SCHOOL:%:STUDENT:SELF:1.0.0')
  OR (${assignment}.subject_role='TEACHER' AND ${assignment}.respondent_role='TEACHER'
   AND ${track}.resource_key LIKE 'education-composition:TEACHER:%:TEACHER:SELF:1.0.0'))
 AND ${assignment}.subject_user_id=${assignment}.respondent_user_id AND ${assignment}.relationship_kind='SELF' AND ${assignment}.perspective='SELF_REPORT'
 AND ${track}.frozen_resource_policy->>'analysisMode'='COHORT_AGGREGATE'
 AND ${track}.frozen_resource_policy#>>'{resultDisclosure,policyKey}'='EDUCATION_SELF_GROUP_V2'
 AND ${assignment}.minimum_respondents=(${track}.frozen_resource_policy->>'minimumRespondents')::integer
)`
const manifestSchema=z.array(z.object({blockId:z.string().guid(),kind:z.enum(['SCALE','FORM','COGNITIVE','SJT']),versionId:z.string().guid(),
 sourceProvider:z.enum(['PRIVATE_VERSION','PUBLIC_FORM','STANDARD_SCALE','LIBRARY_SCALE','COGNITIVE_CONFIG','SJT_RELEASE']),profileArtifactHash:z.string().regex(/^[a-f0-9]{64}$/).optional(),contentHash:z.string(),itemIds:z.array(z.string().guid()),sectionIds:z.array(z.string().guid()),title:z.string()}).strict()).min(1).max(50)
const unitsSchema=z.array(z.object({itemId:z.string(),family:z.enum(['SCALE','COGNITIVE','SJT']).default('SCALE'),scaleId:z.string().nullable(),versionId:z.string().guid(),contentHash:z.string(),
 releaseId:z.string().guid(),definitionHash:z.string(),measurementHash:z.string(),native:educationNativeDescriptorSchema.optional()}).strict()).max(50)

const frozenCompositionIdentityCache=new BoundedTtlCache<Omit<Awaited<ReturnType<typeof loadFrozenCompositionIdentityRow>>,never>>(
 START_READ_CACHE_TTL_MS,
 START_READ_CACHE_MAX_ENTRIES,
)
export const resetEducationCompositionIdentityCacheForTests=()=>{frozenCompositionIdentityCache.clear()}

export type FrozenCompositionTrack={policy:RunResourcePolicy;policyHash:string;organizationId:string;key:string;version:string}
const frozenCompositionCacheKey=(input:FrozenCompositionTrack,manifestHash:string,compositeId:string)=>
 `${input.organizationId}:${input.key}:${input.version}:${input.policyHash}:${manifestHash}:${compositeId}`

function liveCompositionAnchor(input:{compositeId:string;key:string;manifestHash:string;
 origin:z.infer<typeof educationCompositionPolicyBindingSchema>['origin']}){
 const {compositeId,key,manifestHash,origin}=input
 return Prisma.sql`SELECT c.id FROM composite_assessments c
   JOIN education_private_tool_versions original ON original.id=${origin.versionId}
    AND original.content_hash=${origin.contentHash} AND original.entry=${origin.entry} AND original.kind='COMPOSITION'
    AND original.organization_id=${origin.organizationId} AND original.owner_user_id=${origin.ownerUserId}
   WHERE c.id=${compositeId} AND c.creation_key=${key}
    AND c.creation_hash=${canonicalHash(origin)} AND c.training_content_snapshot_hash=${manifestHash}
    AND c.created_by=${origin.ownerUserId} AND c.status='PUBLISHED' AND c.published_at IS NOT NULL
    AND c.product_kind='ORGANIZATION_RESOURCE' AND NOT c.public_enabled AND NOT c.copyable LIMIT 1`
}

/** Warm only committed static content. START still checks live anchors in its transaction. */
export async function prepareFrozenCompositionStart(input:FrozenCompositionTrack):Promise<FrozenCompositionIdentity|undefined>{
 const {runtimeLaunchTarget,educationComposition}=input.policy
 if(runtimeLaunchTarget?.kind!=='COMPOSITE'||!educationComposition)return
 return resolveFrozenCompositionIdentity(prisma,input,true)
}

async function loadFrozenCompositionIdentityRow(tx:Tx,input:{
 policy:RunResourcePolicy;origin:z.infer<typeof educationCompositionPolicyBindingSchema>['origin'];
 binding:z.infer<typeof educationCompositionPolicyBindingSchema>;key:string;
}){
 const [row]=await tx.$queryRaw<Array<{title:string;manifest:unknown;units:unknown;groupReporting?:unknown;publicBindings?:unknown}>>(Prisma.sql`SELECT c.name AS title,original.definition->'groupReporting' AS "groupReporting",
  (SELECT COALESCE(jsonb_agg((b->'source')-ARRAY['kind','profile']),'[]'::jsonb) FROM jsonb_array_elements(original.definition->'blocks') b
   WHERE b#>>'{source,provider}' IN ('STANDARD_SCALE','COGNITIVE_CONFIG') AND b->'source'?'selectedBinding') AS "publicBindings",
  (SELECT jsonb_agg(jsonb_build_object('blockId',b->>'blockId','kind',b->>'kind','versionId',b->>'versionId','contentHash',b->>'contentHash','sourceProvider',b->>'sourceProvider',
   'itemIds',b->'itemIds','sectionIds',b->'sectionIds','title',COALESCE(v.title,g.title,std.snapshot->>'title',library.snapshot->>'title',cog.name,sjt.package#>>'{definition,source,title}',static.instrument_key))||CASE WHEN b?'profileArtifactHash' THEN jsonb_build_object('profileArtifactHash',b->>'profileArtifactHash') ELSE '{}'::jsonb END ORDER BY ordinal)
   FROM jsonb_array_elements(c.training_content_snapshot#>'{educationBinding,manifest}') WITH ORDINALITY blocks(b,ordinal)
   LEFT JOIN education_private_tool_versions v ON v.id=b->>'versionId' AND b->>'sourceProvider'='PRIVATE_VERSION'
   LEFT JOIN survey_governed_tools g ON g.id=b->>'versionId' AND g.family='FORM' AND g.snapshot_hash=b->>'contentHash' AND b->>'sourceProvider'='PUBLIC_FORM'
   LEFT JOIN survey_standard_releases std ON std.id=b->>'versionId' AND std.combination_hash=b->>'contentHash' AND b->>'sourceProvider'='STANDARD_SCALE'
   LEFT JOIN scale_library_entries library_entry ON library_entry.id=b->>'versionId' AND b->>'sourceProvider'='LIBRARY_SCALE'
   LEFT JOIN scale_library_submissions library ON library.id=library_entry.submission_id AND library.snapshot_hash=b->>'contentHash'
   LEFT JOIN cognitive_test_configs cog ON cog.id=b->>'versionId' AND b->>'sourceProvider'='COGNITIVE_CONFIG'
   LEFT JOIN sjt_author_releases sjt ON sjt.id=b->>'versionId' AND b->>'sourceProvider'='SJT_RELEASE'
   LEFT JOIN static_sjt_measurement_mappings static ON static.id=b->>'versionId' AND b->>'sourceProvider'='SJT_RELEASE') AS manifest,
  (SELECT COALESCE(jsonb_agg(jsonb_build_object('itemId',u->>'itemId','family',u->>'family','scaleId',s.id,'versionId',COALESCE(u#>>'{source,privateVersionId}',u#>>'{source,educationStandard,releaseId}',u#>>'{source,libraryEntryId}',u#>>'{source,educationNative,sourceId}'),
   'contentHash',u#>>'{measurement,contentHash}','releaseId',u#>>'{measurement,releaseId}','definitionHash',COALESCE(u#>>'{source,educationStandard,nativeDefinitionHash}',u#>>'{source,educationLibrary,nativeDefinitionHash}',s.definition_hash,u#>>'{source,educationNative,contentHash}'),
   'measurementHash',u#>>'{measurement,measurementHash}')||CASE WHEN u#>'{source,educationNative}' IS NOT NULL THEN jsonb_build_object('native',u#>'{source,educationNative}') ELSE '{}'::jsonb END),'[]'::jsonb)
   FROM jsonb_array_elements(c.training_content_snapshot->'units') u LEFT JOIN scales s ON u->>'family'='SCALE' AND s.id=u#>>'{source,id}') AS units
  FROM composite_assessments c JOIN education_private_tool_versions original ON original.id=${input.origin.versionId}
   AND original.content_hash=${input.origin.contentHash} AND original.entry=${input.origin.entry} AND original.kind='COMPOSITION'
   AND original.organization_id=${input.origin.organizationId} AND original.owner_user_id=${input.origin.ownerUserId}
  WHERE c.id=${input.policy.runtimeLaunchTarget!.ref} AND c.creation_key=${input.key}
   AND c.creation_hash=${canonicalHash(input.origin)} AND c.training_content_snapshot_hash=${input.binding.manifestHash}
   AND c.created_by=${input.origin.ownerUserId} AND c.status='PUBLISHED' AND c.published_at IS NOT NULL
   AND c.product_kind='ORGANIZATION_RESOURCE' AND NOT c.public_enabled AND NOT c.copyable`)
 if(!row)privateToolFail('PRIVATE_COMPOSITION_EXECUTION_INVALID')
 return {
  title:row.title,
  groupReporting:row.groupReporting,
  manifest:manifestSchema.parse(row.manifest),
  units:unitsSchema.parse(row.units),
  selectedBindings:readSelectedSourceBindings(row.publicBindings??[]),
 }
}

/** Batch-verify live composition anchors for already-cached tracks in one SQL
 * roundtrip (used by task-list pagination to avoid N sequential anchor checks).
 * Unmatched anchors are omitted so callers fall back to the single-row check
 * and fail closed identically. */
export async function verifyLiveCompositionAnchorsBatch(
 tx:Tx,
 tracks:readonly FrozenCompositionTrack[],
):Promise<ReadonlySet<string>>{
 const checks:Array<{
  cacheKey:string;compositeId:string;key:string;creationHash:string;manifestHash:string;
  versionId:string;contentHash:string;entry:string;organizationId:string;ownerUserId:string;
 }>=[],seen=new Set<string>()
 for(const input of tracks){
  const launch=input.policy?.runtimeLaunchTarget
  if(launch?.kind!=='COMPOSITE'||!launch.ref||!input.policy?.educationComposition)continue
  const parsedBinding=educationCompositionPolicyBindingSchema.safeParse(input.policy.educationComposition)
  if(!parsedBinding.success)continue
  const binding=parsedBinding.data,origin=binding.origin
  const cacheKey=frozenCompositionCacheKey(input,binding.manifestHash,launch.ref)
  if(seen.has(cacheKey)||!frozenCompositionIdentityCache.get(cacheKey))continue
  seen.add(cacheKey)
  checks.push({
   cacheKey,compositeId:launch.ref,key:input.key,creationHash:canonicalHash(origin),
   manifestHash:binding.manifestHash,versionId:origin.versionId,contentHash:origin.contentHash,
   entry:origin.entry,organizationId:origin.organizationId,ownerUserId:origin.ownerUserId,
  })
 }
 if(!checks.length)return new Set()
 const rows=await tx.$queryRaw<Array<{cacheKey:string}>>(Prisma.sql`
  SELECT req."cacheKey"
  FROM jsonb_to_recordset(${JSON.stringify(checks)}::jsonb) AS req(
   "cacheKey" text,"compositeId" text,"key" text,"creationHash" text,"manifestHash" text,
   "versionId" text,"contentHash" text,"entry" text,"organizationId" text,"ownerUserId" text
  )
  JOIN composite_assessments c ON c.id=req."compositeId" AND c.creation_key=req."key"
   AND c.creation_hash=req."creationHash" AND c.training_content_snapshot_hash=req."manifestHash"
   AND c.created_by=req."ownerUserId" AND c.status='PUBLISHED' AND c.published_at IS NOT NULL
   AND c.product_kind='ORGANIZATION_RESOURCE' AND NOT c.public_enabled AND NOT c.copyable
  JOIN education_private_tool_versions original ON original.id=req."versionId"
   AND original.content_hash=req."contentHash" AND original.entry::text=req."entry"
   AND original.kind='COMPOSITION' AND original.organization_id=req."organizationId"
   AND original.owner_user_id=req."ownerUserId"
 `)
 return new Set(rows.map(row=>row.cacheKey))
}

/** Frozen policy comes from an actual server-loaded Run track. The DB seal and
 * immutable version/children prove content correspondence; this reader checks
 * only the independent header anchors and bounded references, never full source
 * definitions, stimuli, report bodies or full snapshot hashes. No author rights. */
export function readFrozenCompositionIdentity(
 tx:Tx,
 input:FrozenCompositionTrack,
 options?:{verifiedLiveAnchors?:ReadonlySet<string>},
){
 return resolveFrozenCompositionIdentity(tx,input,false,options?.verifiedLiveAnchors)
}

async function resolveFrozenCompositionIdentity(
 tx:Tx,
 input:FrozenCompositionTrack,
 prepareOnly=false,
 verifiedLiveAnchors?:ReadonlySet<string>,
){
 const policy=input.policy,binding=educationCompositionPolicyBindingSchema.parse(policy.educationComposition),origin=binding.origin
 if(origin.variantKey==='TEACHER:EXPERT_REPORT')privateToolFail('PRIVATE_COMPOSITION_FIELD_INVITATION_REQUIRED',400)
 const variant=educationCompositionVariant(origin)
 const group=origin.variantKey===(origin.entry==='SCHOOL'?'STUDENT:SELF':'TEACHER:SELF')&&policy.analysisMode==='COHORT_AGGREGATE'
  &&policy.resultDisclosure?.policyKey==='EDUCATION_SELF_GROUP_V2'
 if(input.version!=='1.0.0'||policy.version!==input.version||policy.family!=='BUNDLE'||policy.key!==input.key
  ||educationCompositionKey(origin)!==input.key||origin.organizationId!==input.organizationId||canonicalHash(policy)!==input.policyHash
  ||policy.runtimeLaunchTarget?.kind!=='COMPOSITE'||policy.scientificMaturity!=='PILOT'
  ||(isStudentComposition(origin)?!validStudentCompositionPolicy(policy):!group&&(policy.analysisMode!=='INDIVIDUAL_ONLY'||policy.minimumRespondents!==null))
  ||canonicalHash([policy.subjectRoles,policy.respondentRoles,policy.relationshipKinds,policy.perspectives])
   !==canonicalHash([[variant.subjectRole],[variant.respondentRole],variant.relationshipKinds.filter(kind=>kind!=='COURSE_TEACHER_STUDENT'),[variant.perspective]]))
  privateToolFail('PRIVATE_COMPOSITION_EXECUTION_INVALID')
 const isRootClient=tx===(prisma as unknown as Tx)
 const cacheKey=frozenCompositionCacheKey(input,binding.manifestHash,policy.runtimeLaunchTarget.ref)
 const cached=frozenCompositionIdentityCache.get(cacheKey)
 let parsed:NonNullable<typeof cached>
 if(cached){
  // Speculative preparation leaves the live anchor to START's source query.
  if(!prepareOnly&&!verifiedLiveAnchors?.has(cacheKey)){
   const [live]=await tx.$queryRaw<Array<{id:string}>>(liveCompositionAnchor({
    compositeId:policy.runtimeLaunchTarget.ref,key:input.key,manifestHash:binding.manifestHash,origin,
   }))
   if(!live)privateToolFail('PRIVATE_COMPOSITION_EXECUTION_INVALID')
  }
  parsed=cached
 }else{
  // Populate global cache only from non-transactional root reads so a rolled-back
  // transaction can never leave uncommitted composition state in memory.
  parsed=isRootClient
   ?await frozenCompositionIdentityCache.singleFlight(cacheKey,async()=>{
     const value=await loadFrozenCompositionIdentityRow(tx,{policy,origin,binding,key:input.key})
     frozenCompositionIdentityCache.set(cacheKey,value)
     return value
    })
   :await loadFrozenCompositionIdentityRow(tx,{policy,origin,binding,key:input.key})
 }
 if(group)assertSchoolCompositionGroupIdentity(policy,parsed.groupReporting)
 else if(parsed.groupReporting!=null)privateToolFail('PRIVATE_COMPOSITION_EXECUTION_INVALID')
 return {kind:'COMPOSITION' as const,origin,compositeId:policy.runtimeLaunchTarget.ref,title:parsed.title,policy,policyHash:input.policyHash,binding,
  manifest:parsed.manifest,units:parsed.units,selectedBindings:parsed.selectedBindings,identityOnly:true as const}
}
export type FrozenCompositionIdentity=Awaited<ReturnType<typeof readFrozenCompositionIdentity>>
export type CheckedCompositionIdentity={tx:Tx;identity:FrozenCompositionIdentity}

export async function assertFrozenCompositionPublication(tx:Tx,identity:FrozenCompositionIdentity):Promise<void>{
 const [live]=await tx.$queryRaw<Array<{id:string}>>(liveCompositionAnchor({
  compositeId:identity.compositeId,key:identity.policy.key,manifestHash:identity.binding.manifestHash,origin:identity.origin,
 }))
 if(!live)privateToolFail('PRIVATE_COMPOSITION_EXECUTION_INVALID')
}

/** Collection boundaries only. NEW_START rechecks the publisher's author right;
 * a participant never needs that role. Continuation uses its frozen admission,
 * while emergency stops still fence collection. Ordinary role withdrawal does
 * not destroy an entered attempt or historical report. */
export async function assertCompositionCollection(tx:Tx,identity:Pick<FrozenCompositionIdentity,'origin'>&{
 units:ReadonlyArray<{releaseId:string;scaleId?:string|null;native?:{provider:string;sourceMeasurementReleaseId?:string}}>;manifest:ReadonlyArray<{sourceProvider:string;versionId:string;contentHash:string;profileArtifactHash?:string}>;selectedBindings?:SelectedSourceBindings
},purpose:'NEW_START'|'PUBLISHED_SELF_START'|'BOUND_COLLECTION',lock=false,libraryUses?:LockedEducationLibraryUses,liveAnchor?:Pick<FrozenCompositionIdentity,'compositeId'|'policy'|'binding'|'origin'>){
 if(isStudentComposition(identity.origin)&&process.env.HUITEACHER_STUDENT_FEEDBACK_ENABLED!=='true')privateToolFail('HUITEACHER_STUDENT_FEEDBACK_DISABLED',403)
 const c={entry:identity.origin.entry,organizationId:identity.origin.organizationId,principal:{userId:identity.origin.ownerUserId,accountDomain:'SCHOOL' as const}}
 if(purpose==='NEW_START')await authorizePrivateTool(tx,c)
 // The native retirement writer updates config before measurement. Hold the
 // existing current-use check in that same order before collection locks.
 if(purpose==='NEW_START')await assertEducationCognitiveOriginalUse(tx,c,identity.manifest.filter(block=>block.sourceProvider==='COGNITIVE_CONFIG'&&!block.profileArtifactHash).map(block=>block.versionId),lock)
 const releases=[...new Set(identity.units.flatMap(unit=>[unit.releaseId,...(unit.native?.sourceMeasurementReleaseId?[unit.native.sourceMeasurementReleaseId]:[])]))],scales=[...new Set(identity.units.flatMap(unit=>unit.scaleId?[unit.scaleId]:[]))]
 if(lock)await assertScaleLibraryCollectionAllowed(tx,releases,scales)
 const [row]=await tx.$queryRaw<Array<{stopped:boolean;unavailable:boolean;anchorOk:boolean}>>(Prisma.sql`SELECT
  ${liveAnchor ? Prisma.sql`EXISTS(${liveCompositionAnchor({
    compositeId:liveAnchor.compositeId,key:liveAnchor.policy.key,
    manifestHash:liveAnchor.binding.manifestHash,origin:liveAnchor.origin,
  })})` : Prisma.sql`TRUE`} AS "anchorOk",
  EXISTS(SELECT 1 FROM scale_library_emergency_stops s WHERE s.target_kind='RELEASE' AND s.target_id=ANY(${releases}::text[])
   OR s.target_kind='TRAINING_SCALE' AND s.target_id=ANY(${scales}::text[])) AS stopped,
  (EXISTS(SELECT 1 FROM measurement_content_releases WHERE id=ANY(${releases}::text[]) AND status<>'PUBLISHED')
   OR EXISTS(SELECT 1 FROM scales WHERE id=ANY(${scales}::text[]) AND status<>'PUBLISHED')
   OR EXISTS(SELECT 1 FROM measurement_content_releases m JOIN cognitive_assignments a ON a.id=m.scope->>'resourceId'
    WHERE m.id=ANY(${releases}::text[]) AND m.family='COGNITIVE' AND m.scope->>'product'=${identity.origin.entry} AND a.status<>'PUBLISHED')) AS unavailable`)
 if(row.anchorOk===false)privateToolFail('PRIVATE_COMPOSITION_EXECUTION_INVALID')
 if(row.stopped||purpose!=='BOUND_COLLECTION'&&row.unavailable)privateToolFail('PRIVATE_COMPOSITION_COLLECTION_UNAVAILABLE',403)
 if(purpose==='PUBLISHED_SELF_START'&&c.entry==='TEACHER'){
  // Self START normally reuses the published source. Teaching evaluation has
  // a separate reversible entry policy that still gates fresh entrants.
  const forms=identity.manifest.filter(block=>block.sourceProvider==='PUBLIC_FORM')
  if(forms.length){
   const policies=await tx.$queryRaw<Array<{admitted:boolean}>>(Prisma.sql`
    SELECT (t.state='ONLINE' AND ${teachingEvaluationAdmission('TEACHER',lock)}) AS admitted
    FROM survey_governed_tools t
    WHERE (t.id,t.snapshot_hash) IN (${Prisma.join(forms.map(form=>Prisma.sql`(${form.versionId},${form.contentHash})`))})
      AND COALESCE(t.reference->'metadata'->'annotations' ? 'teachingEvaluationRole',false)
    ORDER BY t.id ${lock?Prisma.sql`FOR SHARE OF t`:Prisma.empty}
   `)
   if(policies.some(policy=>!policy.admitted))privateToolFail('PUBLIC_SOURCE_USE_REQUIRED',403)
  }
 }
 if(purpose==='NEW_START'){
  const libraries=identity.manifest.filter(block=>block.sourceProvider==='LIBRARY_SCALE')
  await assertEducationLibraryUses(tx,c,libraries.map(source=>source.versionId),{locked:libraryUses,requireLocked:lock})
  await assertEducationLibraryHeaders(tx,libraries,lock)
  const sources=identity.manifest.map(block=>educationBlockPublicSource({...block,provider:block.sourceProvider,...(block.profileArtifactHash?{artifactHash:block.profileArtifactHash}:{})})).filter((source):source is NonNullable<typeof source>=>source!==null)
  const keys=[...new Set(sources.map(educationPublicSourceKey))]
  if(keys.length){
   const headers=await readEducationPublicSourceHeaders(tx,sources,lock,c.entry),allowed=await readEducationPublicUse(tx,c,keys,lock,identity.selectedBindings,true)
   if(headers.size!==keys.length||allowed.size!==keys.length)privateToolFail('PUBLIC_SOURCE_USE_REQUIRED',403)
  }
 }
 return scales
}

/** Exact persisted execution/assignment identity. The consuming START, FINAL
 * or report layer owns current actor/relationship/consent checks; source reading
 * does not repeat that query or confer those rights. */
export async function readCompositionExecutionSource(tx:Tx,input:{executionId?:string;assignmentRef?:string;actorUserId?:string;compositeId?:string;parentAttemptId?:string},checked?:CheckedCompositionIdentity){
 const known=checked?.tx===tx?checked.identity:undefined
 // On the exact same locked track, check publication in this SELECT and
 // reuse the provenance reader's parsed manifest and unit identities.
 const currentAnchor=known?Prisma.sql`CASE WHEN
   t.resource_policy_hash=${known.policyHash} AND t.resource_key=${known.policy.key}
   AND t.resource_version=${known.policy.version} AND t.organization_id=${known.origin.organizationId}
   THEN EXISTS(${liveCompositionAnchor({compositeId:known.compositeId,key:known.policy.key,
    manifestHash:known.binding.manifestHash,origin:known.origin})}) END`:Prisma.sql`NULL::boolean`
 const [row]=await tx.$queryRaw<Array<{executionId:string;organizationId:string;key:string;version:string;policy:RunResourcePolicy;policyHash:string;
  assignmentRef:string;subjectUserId:string;respondentUserId:string;subjectRole:string;respondentRole:string;relationshipKind:string;perspective:string;receiptOnly:boolean;
  bindingKind:string|null;bindingRef:string|null;status:string;runStatus:string;assignmentStatus:string;product:'SCHOOL'|'TEACHER';
  checkedAnchorCurrent:boolean|null}>>(Prisma.sql`
  SELECT e.id AS "executionId",e.organization_id AS "organizationId",t.resource_key AS key,t.resource_version AS version,
   t.frozen_resource_policy AS policy,t.resource_policy_hash AS "policyHash",t.receipt_only AS "receiptOnly",a.id AS "assignmentRef",a.subject_user_id AS "subjectUserId",
   a.respondent_user_id AS "respondentUserId",a.subject_role AS "subjectRole",a.respondent_role AS "respondentRole",a.relationship_kind AS "relationshipKind",a.perspective,
   e.runtime_binding_kind AS "bindingKind",e.runtime_binding_ref AS "bindingRef",e.status,
   r.status AS "runStatus",a.status AS "assignmentStatus",CASE WHEN school.run_id IS NOT NULL THEN 'SCHOOL' ELSE 'TEACHER' END AS product,
   ${currentAnchor} AS "checkedAnchorCurrent"
  FROM assessment_run_executions e JOIN assessment_runs r ON r.id=e.run_id AND r.organization_id=e.organization_id
  JOIN assessment_run_tracks t ON t.id=e.track_id AND t.run_id=e.run_id AND t.organization_id=e.organization_id
  JOIN relational_assessment_assignments a ON a.id=e.relational_assignment_id AND a.policy_domain='ORGANIZATION_RUN'
   AND a.resource_kind=t.resource_family AND a.resource_key=t.resource_key AND a.resource_version=t.resource_version
   AND (a.analysis_mode='INDIVIDUAL_ONLY' OR (a.analysis_mode='COHORT_AGGREGATE' AND a.subject_role='TEACHER' AND a.respondent_role='STUDENT')
    OR ${schoolSelfGroupAssignmentSql(Prisma.sql`t`,Prisma.sql`a`)})
  JOIN assessment_run_actor_snapshots subject ON subject.id=e.subject_actor_snapshot_id AND subject.organization_id=e.organization_id
   AND subject.run_id=e.run_id AND subject.user_id=a.subject_user_id AND subject.actor_role=a.subject_role
  JOIN assessment_run_actor_snapshots respondent ON respondent.id=e.respondent_actor_snapshot_id AND respondent.organization_id=e.organization_id
   AND respondent.run_id=e.run_id AND respondent.user_id=a.respondent_user_id AND respondent.actor_role=a.respondent_role
  LEFT JOIN huiteacher_evaluation_run_links teacher ON teacher.organization_id=e.organization_id AND teacher.run_id=e.run_id
  LEFT JOIN campus_activity_runs school ON school.organization_id=e.organization_id AND school.run_id=e.run_id
  WHERE ${input.executionId?Prisma.sql`e.id=${input.executionId}`:Prisma.sql`a.id=${input.assignmentRef??''}`}
   AND t.resource_family='BUNDLE'
   AND ((school.run_id IS NOT NULL AND teacher.run_id IS NULL AND a.subject_role='STUDENT'
     AND t.resource_key LIKE 'education-composition:SCHOOL:%')
    OR (teacher.run_id IS NOT NULL AND school.run_id IS NULL AND a.subject_role='TEACHER'
     AND t.resource_key LIKE 'education-composition:TEACHER:%' AND (a.respondent_role='TEACHER'
      OR (a.respondent_role='STUDENT' AND EXISTS(SELECT 1 FROM huiteacher_student_eval_configs cfg
       WHERE cfg.organization_id=e.organization_id AND cfg.event_id=teacher.event_id AND cfg.composition_version_id IS NOT NULL
        AND ${studentEvaluationTrackConfigSql(Prisma.sql`t`,Prisma.sql`cfg`)})))))`)
 if(!row||!['PUBLISHED','CLOSED'].includes(row.runStatus)||!['ASSIGNED','STARTED','COMPLETED'].includes(row.status)
  ||!['OPEN','STARTED','COMPLETED'].includes(row.assignmentStatus)||(input.actorUserId!==undefined&&input.actorUserId!==row.respondentUserId))
  privateToolFail('PRIVATE_COMPOSITION_EXECUTION_INVALID')
 if(row.checkedAnchorCurrent===false)privateToolFail('PRIVATE_COMPOSITION_EXECUTION_INVALID')
 const identity=known&&row.checkedAnchorCurrent===true?known:await readFrozenCompositionIdentity(tx,row)
 if(identity.origin.entry!==row.product||input.compositeId!==undefined&&identity.compositeId!==input.compositeId)
  privateToolFail('PRIVATE_COMPOSITION_EXECUTION_INVALID')
 if(!matchesEducationCompositionRespondent(identity.origin,row))privateToolFail('PRIVATE_COMPOSITION_EXECUTION_INVALID')
 if(input.parentAttemptId!==undefined){
  const parent=await tx.compositeAssessmentAttempt.findUnique({where:{id:input.parentAttemptId},select:{userId:true,subjectUserId:true,respondentUserId:true,assignmentRef:true,compositeAssessmentId:true}})
  if(row.bindingKind!=='COMPOSITE'||row.bindingRef!==input.parentAttemptId||!parent||parent.assignmentRef!==row.assignmentRef
   ||parent.userId!==row.respondentUserId||parent.subjectUserId!==row.subjectUserId||parent.respondentUserId!==row.respondentUserId
   ||parent.compositeAssessmentId!==identity.compositeId)privateToolFail('PRIVATE_COMPOSITION_EXECUTION_INVALID')
 }
 return {identity,...row}
}
export type KnownPublishedSelfCompositionSource = {
 product:'SCHOOL'|'TEACHER'
 assignmentRef:string
 subjectUserId:string
 respondentUserId:string
 receiptOnly:boolean
}
export async function admitCompositionStart(tx:Tx,input:{executionId:string;compositeId:string;actorUserId:string},libraryUses?:LockedEducationLibraryUses,checked?:CheckedCompositionIdentity,publishedSelfWhole=false,knownSelfSource?:KnownPublishedSelfCompositionSource){
 if(publishedSelfWhole&&knownSelfSource&&checked?.tx===tx){
  const identity=checked.identity
  if(identity.origin.entry!==knownSelfSource.product||identity.compositeId!==input.compositeId||knownSelfSource.subjectUserId!==knownSelfSource.respondentUserId||knownSelfSource.respondentUserId!==input.actorUserId)
   privateToolFail('PRIVATE_COMPOSITION_EXECUTION_INVALID')
  const checkedScaleIds=await assertCompositionCollection(tx,identity,'PUBLISHED_SELF_START',true,libraryUses,identity)
  return issueVerifiedEducationStart({tx,product:knownSelfSource.product,compositeId:identity.compositeId,assignmentRef:knownSelfSource.assignmentRef,
   subjectUserId:knownSelfSource.subjectUserId,respondentUserId:knownSelfSource.respondentUserId,composition:identity.binding,
   checkedScaleIds:new Set(checkedScaleIds),receiptOnly:knownSelfSource.receiptOnly})
 }
 const source=await readCompositionExecutionSource(tx,input,checked)
 const checkedScaleIds=await assertCompositionCollection(tx,source.identity,publishedSelfWhole?'PUBLISHED_SELF_START':'NEW_START',true,libraryUses)
 return issueVerifiedEducationStart({tx,product:source.product,compositeId:source.identity.compositeId,assignmentRef:source.assignmentRef,
  subjectUserId:source.subjectUserId,respondentUserId:source.respondentUserId,composition:source.identity.binding,
  checkedScaleIds:new Set(checkedScaleIds),receiptOnly:source.receiptOnly})
}

/** Before Organization/Run/Execution locks, for this actual frozen respondent
 * only. An unavailable U is recorded, not thrown here: concurrent reconciliation
 * may discover an already-entered attempt, which keeps its completion right. */
export async function lockCompositionStartLibraryUses(tx:Tx,input:{executionId:string;actorUserId:string}){
 const [row]=await tx.$queryRaw<Array<{entry:'SCHOOL'|'TEACHER'|null;organizationId:string|null;ownerId:string|null;
  entryIds:string[];nativeIds:string[]}>>(Prisma.sql`
  SELECT v.entry,v.organization_id AS "organizationId",v.owner_user_id AS "ownerId",sources.*
  FROM assessment_run_executions e JOIN assessment_run_tracks t ON t.id=e.track_id AND t.run_id=e.run_id AND t.organization_id=e.organization_id
  JOIN assessment_run_actor_snapshots respondent ON respondent.id=e.respondent_actor_snapshot_id AND respondent.organization_id=e.organization_id
   AND respondent.run_id=e.run_id AND respondent.user_id=${input.actorUserId}
  JOIN composite_assessments c ON c.id=t.frozen_resource_policy#>>'{runtimeLaunchTarget,ref}' AND c.creation_key=t.resource_key
   AND c.training_content_snapshot_hash=t.frozen_resource_policy#>>'{educationComposition,manifestHash}'
  LEFT JOIN education_private_tool_versions v ON v.id=c.training_content_snapshot#>>'{educationBinding,origin,versionId}'
   AND v.organization_id=e.organization_id AND c.created_by=v.owner_user_id AND v.kind='COMPOSITION'
  CROSS JOIN LATERAL (
   SELECT COALESCE(array_agg(DISTINCT b->>'versionId') FILTER (WHERE b->>'sourceProvider'='LIBRARY_SCALE'),'{}') AS "entryIds",
    COALESCE(array_agg(DISTINCT b->>'versionId') FILTER (WHERE b->>'sourceProvider'='SJT_RELEASE'),'{}') AS "nativeIds"
   FROM jsonb_array_elements(c.training_content_snapshot#>'{educationBinding,manifest}') b
  ) sources
  WHERE e.id=${input.executionId} AND e.runtime_binding_ref IS NULL AND t.resource_family='BUNDLE'
   AND t.resource_key LIKE 'education-composition:%'`)
 if(!row)return
 await lockEducationNativeSourceIds(tx,row.nativeIds)
 if(!row.entryIds.length||!row.entry||!row.organizationId||!row.ownerId)return
 const context:PrivateToolContext={entry:row.entry,organizationId:row.organizationId,principal:{userId:row.ownerId,accountDomain:'SCHOOL'}}
 return {context,entryIds:row.entryIds,uses:await lockEducationLibraryUses(tx,context,row.entryIds)}
}

/** FINAL uses a previously DB-bound immutable attempt binding, not a caller
 * receipt. One header assertion can be reused for all its measurement units. */
export async function assertSealedCompositionAnchor(tx:Tx,raw:EducationCompositionRuntimeAnchor,compositeId:string,ownerId:string){
 return (await readSealedCompositionContent(tx,{compositeId,ownerId,anchor:educationCompositionRuntimeAnchorSchema.parse(raw)})).anchor
}
