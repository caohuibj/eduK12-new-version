import {scaleSourceClassificationTags,catalogClassificationTags,catalogTagFacets,matchesCatalogDiscovery,type CatalogDiscoveryFilters} from '../scale/library/catalog-discovery'
import {scaleAssessmentMediaReferences} from '../scale/scale-image-retention'
import {retainAssessmentAssetReferences} from '../assessment-media/assessment-asset'
import {authorizedTrainingMaterial} from '../assessment-media/training-materials'
import { isProvisionedGitScalePublisher } from '../scale/onboarding/git-release-actor'
import {ensureStandardNativeScale} from '../scale/onboarding/standard-release-native'
import {computeDeclaredStandardTrial} from './standard-triplet.trial'
import {approveStandardCombinationEntryPolicies,exactStandardCombinationEntryProducts,type StandardCombinationEntryProduct} from '../assessment-governance/tool-entry-policy'
import {toolReference} from './tool-reference'
import {copyTripletContent} from './standard-triplet.content'
import {randomUUID} from 'node:crypto'
import {Prisma,type PrismaClient} from '@prisma/client'
import {prisma} from '../../config/database'
import {canonicalHash} from '../assessment-runtime/canonical'
import {getScaleInstrumentSource,listScaleInstrumentSources} from '../scale/onboarding/instrument-registry'
import {resolveScaleReference} from '../assessment-reference/reference'
import {hashScaleDefinition} from '../scale/scale-definition'
import {scoreScale} from '../scale/scale-scoring'
import {databaseContentSource,materializeImportedContent,activateImportedContent} from '../scale/component-import/native-source'
import {getContentReleaseBatch,publishContentRelease} from '../measurement-content/repository'
import {standardReleaseEntryProducts} from '../measurement-content/eligible-standard'
import {describeStandardCombination,standardCombinationMeasurementInput,selectedStandardReport} from '../measurement-content/standard-combination'
import {scaleMeasurementRelease} from '../measurement-content/scale'
import {renderDeclaredReport,type ReportReferenceFact} from '../measurement-content/report-renderer'
import {computeSurveyFinal} from './final.compute'
import {tripletSnapshot,registeredParts,sourceParts,composeTriplet,type Part,type Triplet,type Axis} from './standard-triplet.model'
import type {ResearchFrozenPublication} from './publication.service'
import {validAdminProof,ADMIN_STEP_UP_SECONDS,type AdminSessionProof} from '../admin-permissions/proof'
import {AdminPermissionError} from '../admin-permissions/service'
type Db=PrismaClient|Prisma.TransactionClient
export type StandardRelease={id:string;tool_key:string;combination_hash:string;snapshot:Triplet;reference:unknown;state:'APPROVED'|'TRIAL_RUNNING'|'TRIAL_FAILED'|'ONLINE'|'WITHDRAWN';version:number;approved_by:string;approved_at:Date;latest_trial:string|null;lease_until:Date|null;blockers:string[];measurement_release:{releaseId:string;contentHash:string}|null}
const fail=(status:number,message:string):never=>{throw new AdminPermissionError(status,message)}
export async function assertStandardSystem(db:Db,actor:string,proof?:AdminSessionProof){
 const [user]=await db.$queryRaw<Array<{id:string}>>`SELECT id FROM users WHERE id=${actor} AND platform_role='SYSTEM_ADMIN' AND account_domain IN ('LEGACY','TRAINING') AND is_active AND NOT is_frozen AND NOT must_change_password AND (expires_at IS NULL OR expires_at>clock_timestamp()) FOR SHARE`
 if(!user)fail(403,'只有独立系统管理员可以批准工具上线')
 if(proof){
  if(!validAdminProof(proof,ADMIN_STEP_UP_SECONDS))fail(403,'批准或试运行需要近期管理员双因素验证')
  const [current]=await db.$queryRaw<Array<{id:string}>>`SELECT id FROM users WHERE id=${actor} AND token_version=${proof.tokenVersion} FOR SHARE`
  if(!current)fail(403,'管理员会话已撤销，请重新登录')
 }
}
export async function standardReleaseRow(db:Db,id:string,lock=false){
 const rows=await db.$queryRaw<StandardRelease[]>(Prisma.sql`SELECT * FROM survey_standard_releases WHERE id=${id} ${lock?Prisma.sql`FOR UPDATE`:Prisma.sql`FOR SHARE`}`)
 if(!rows[0])fail(404,'审批版本不存在')
 return rows[0]
}
type StandardReleaseWithEntries=StandardRelease&{entries?:StandardCombinationEntryProduct[]}
const stateView=(r:StandardReleaseWithEntries)=>({id:r.id,state:r.state,version:r.version,approvedBy:r.approved_by,approvedAt:r.approved_at,latestTrial:r.latest_trial,blockers:r.blockers,combinationHash:r.combination_hash,...(r.entries?{entries:r.entries}:{}),versions:Object.fromEntries(Object.entries(r.snapshot.parts).map(([axis,p])=>[axis,{version:p.version,hash:p.hash}]))})
async function partsFor(db:Db,key:string){
 const rows=await db.$queryRaw<Array<{axis:Axis;version:string;content_hash:string;payload:unknown;source_version:string;reference:Part['reference']}>>`SELECT * FROM survey_standard_versions WHERE tool_key=${key} ORDER BY created_at DESC LIMIT 300`
 return [...new Map([...registeredParts(key),...rows.map(r=>({axis:r.axis,version:r.version,hash:r.content_hash,payload:r.payload,sourceVersion:r.source_version,reference:r.reference}))].map(p=>[p.axis+':'+p.hash,p])).values()]
}
export type Selection={toolKey:string;CONTENT:string;PARAMETERS:string;REPORT:string}
export async function previewStandardTriplet(db:Db,actor:string,selection:Selection){
 await assertStandardSystem(db,actor)
 const available=await partsFor(db,selection.toolKey),parts={} as Record<Axis,Part>
 for(const axis of ['CONTENT','PARAMETERS','REPORT'] as const){const found=available.find(p=>p.axis===axis&&p.hash===selection[axis]);if(!found)fail(409,axis+' 所选版本不存在或已变化');parts[axis]=found!}
 const triplet=composeTriplet(selection.toolKey,parts)
 const imported=databaseContentSource(parts.CONTENT)
 const scale=await db.scale.findUnique({where:imported?{id:imported.scaleId}:{code:selection.toolKey},select:{id:true,creatorId:true,name:true,description:true,tags:true,createdAt:true}})
 const applications=scale?await db.$queryRaw<unknown[]>`SELECT to_jsonb(s) AS record FROM scale_library_submissions s WHERE source_id=${scale.id} ORDER BY created_at`:[]
 const publications=scale?await db.$queryRaw<unknown[]>`SELECT to_jsonb(a) AS record FROM scale_publication_audits a WHERE scale_id=${scale.id}`:[]
 triplet.reference=toolReference('SCALE',selection.toolKey,{...triplet.reference.metadata,originalScaleRecord:scale},applications,publications)
 return triplet
}
type StandardCatalogFilters=CatalogDiscoveryFilters&{exactToolKey?:string;exactInstrumentVersion?:string}
export async function standardTripletCatalog(actor:string,page=1,filters:StandardCatalogFilters={}){
 await assertStandardSystem(prisma,actor)
 const all=listScaleInstrumentSources()
 const exact=filters.exactToolKey&&filters.exactInstrumentVersion
 const importedFlag=Prisma.sql`snapshot#>>'{parts,CONTENT,reference,metadata,databaseSource,kind}'='DB_IMPORTED'`
 const stored=await prisma.$queryRaw<Array<{tool_key:string;instrument_version:string;title:string;combination_hash:string;versions:Array<{axis:Axis;version:string;hash:string}>;blockers:string[];imported:boolean;metadata:{catalog?:{construct?:Parameters<typeof catalogClassificationTags>[0];population?:NonNullable<Parameters<typeof catalogClassificationTags>[1]>['population']};instruction?:{language:string}}}>>(Prisma.sql`SELECT DISTINCT ON(tool_key,snapshot->>'instrumentVersion',COALESCE(${importedFlag},false))
  tool_key,snapshot->>'instrumentVersion' AS instrument_version,snapshot->>'title' AS title,combination_hash,blockers,COALESCE(${importedFlag},false) AS imported,
  jsonb_build_array(jsonb_build_object('axis','CONTENT','version',snapshot#>>'{parts,CONTENT,version}','hash',snapshot#>>'{parts,CONTENT,hash}'),
   jsonb_build_object('axis','PARAMETERS','version',snapshot#>>'{parts,PARAMETERS,version}','hash',snapshot#>>'{parts,PARAMETERS,hash}'),
   jsonb_build_object('axis','REPORT','version',snapshot#>>'{parts,REPORT,version}','hash',snapshot#>>'{parts,REPORT,hash}')) AS versions,
  snapshot#>'{parts,CONTENT,reference,metadata}' AS metadata FROM survey_standard_releases
  WHERE ${exact?Prisma.sql`tool_key=${filters.exactToolKey} AND snapshot->>'instrumentVersion'=${filters.exactInstrumentVersion}`:importedFlag}
  ORDER BY tool_key,snapshot->>'instrumentVersion',COALESCE(${importedFlag},false),created_at DESC,id DESC`)
 const historical=stored.filter(row=>row.imported||!getScaleInstrumentSource(row.tool_key,row.instrument_version))
 if(exact&&historical.some(row=>row.imported)&&(
  getScaleInstrumentSource(filters.exactToolKey!,filters.exactInstrumentVersion!)||historical.some(row=>!row.imported)
 ))fail(409,'此题本版本同时存在代码来源和导入来源，请核对精确来源身份')
 const entries=[...all.map(source=>({key:source.identity.instrumentKey,version:source.identity.instrumentVersion,title:source.catalog.identity.canonicalName,source,stored:null as typeof historical[number]|null,
  tags:scaleSourceClassificationTags(source)})),...historical.map(row=>({key:row.tool_key,version:row.instrument_version,title:row.title,source:null,stored:row,
   tags:catalogClassificationTags(row.metadata?.catalog?.construct??{}, {population:row.metadata?.catalog?.population,targetLocale:row.metadata?.instruction?.language})}))]
 const tagFacets=catalogTagFacets(entries.map(e=>e.tags))
 const sources=entries.filter(e=>(!filters.exactToolKey||e.key===filters.exactToolKey)
  &&(!filters.exactInstrumentVersion||e.version===filters.exactInstrumentVersion)&&matchesCatalogDiscovery([e.title,e.key,e.version,e.source?.catalog.identity.instrumentFamily??'',e.source?.catalog.construct.constructDefinition??''],e.tags,filters))
  .sort((a,b)=>(a.key+':'+a.version).localeCompare(b.key+':'+b.version))
 const selected=sources.slice((page-1)*25,page*25)
 const entryProducts=standardReleaseEntryProducts('r')
 const states=selected.length?await prisma.$queryRaw<StandardReleaseWithEntries[]>(Prisma.sql`SELECT r.*,${entryProducts.entries} AS entries
  FROM survey_standard_releases r ${entryProducts.joins}
  WHERE (r.tool_key,r.snapshot->>'instrumentVersion') IN (${Prisma.join(selected.map(s=>Prisma.sql`(${s.key},${s.version})`))}) ORDER BY r.created_at DESC,r.id DESC`):[]
 return {page,hasMore:page*25<sources.length,tagFacets,list:selected.map(s=>{
  const releases=states.filter(r=>r.tool_key===s.key&&r.snapshot.instrumentVersion===s.version
   &&(r.snapshot.parts.CONTENT.reference.metadata.databaseSource!==undefined)===Boolean(s.stored?.imported)).map(stateView)
  if(s.stored)return {toolKey:s.key,instrumentVersion:s.version,title:s.title,versions:s.stored.versions,combinationHash:s.stored.combination_hash,blockers:s.stored.blockers,releases,tags:s.tags.map(t=>t.id),classificationTags:s.tags}
  const parts=sourceParts(s.key,s.version),p=Object.fromEntries(parts.map(p=>[p.axis,p])) as Record<Axis,Part>
  let candidate:Triplet|undefined,blockers:string[]=[]
  try{if(parts.length===3)candidate=composeTriplet(s.key,p);else blockers=['尚缺完整的内容、参数与报告版本，当前只有目录资料']}catch(e){blockers=[e instanceof Error?e.message:'版本结构不完整']}
  return {toolKey:s.key,instrumentVersion:s.version,title:s.title,versions:parts.map(p=>({axis:p.axis,version:p.version,hash:p.hash})),combinationHash:candidate?.combinationHash??null,blockers:[...blockers,...(candidate?.blockers??[])],releases,tags:s.source!.catalog.construct.constructOverlapTags,classificationTags:s.tags}
 })}
}
export async function standardTripletDetail(actor:string,key:string,version:string){
 await assertStandardSystem(prisma,actor)
 const available=await partsFor(prisma,key)
 const entryProducts=standardReleaseEntryProducts('r')
 const importedFlag=Prisma.sql`COALESCE(r.snapshot#>>'{parts,CONTENT,reference,metadata,databaseSource,kind}'='DB_IMPORTED',false)`
 const history=await prisma.$queryRaw<Array<StandardReleaseWithEntries&{hasImported:boolean;hasCodePackage:boolean}>>(Prisma.sql`SELECT r.*,${entryProducts.entries} AS entries,
  bool_or(${importedFlag}) OVER () AS "hasImported",bool_or(NOT ${importedFlag}) OVER () AS "hasCodePackage"
  FROM survey_standard_releases r ${entryProducts.joins}
  WHERE r.tool_key=${key} AND r.snapshot->>'instrumentVersion'=${version} ORDER BY r.created_at DESC,r.id DESC LIMIT 50`)
 const stored=history[0]
 if(stored?.hasImported&&(stored.hasCodePackage||getScaleInstrumentSource(key,version)))fail(409,'此题本版本同时存在代码来源和导入来源，请核对精确来源身份')
 const registered=sourceParts(key,version)
 // Historical details use the approved snapshot; a new preview checks current sources.
 const defaults=stored?Object.values(stored.snapshot.parts):registered
 const selection=Object.fromEntries(defaults.map(p=>[p.axis,p.hash])) as Omit<Selection,'toolKey'>
 const trials=history.length?await prisma.$queryRaw(Prisma.sql`SELECT release_id AS "releaseId",run_id AS "runId",case_index AS "caseIndex",record_hash AS "recordHash",created_at AS "createdAt",scores,report FROM survey_standard_trials WHERE release_id IN (${Prisma.join(history.map(r=>r.id))}) ORDER BY created_at DESC LIMIT 150`):[]
 const measurements=await getContentReleaseBatch(prisma,history.flatMap(r=>r.measurement_release?[r.measurement_release.releaseId]:[]))
 const versionMappings=history.map(r=>describeStandardCombination(r,r.measurement_release?measurements.get(r.measurement_release.releaseId)??null:null))
 return {available,selection:{toolKey:key,...selection},history:history.map(r=>({...stateView(r),reference:r.reference})),versionMappings,trials,reference:stored?stored.reference:defaults.length===3?(await previewStandardTriplet(prisma,actor,{toolKey:key,...selection})).reference:defaults[0]?.reference??null}
}

async function audit(db:Prisma.TransactionClient,actor:string,action:string,metadata:object){await db.surveyEvent.create({data:{id:randomUUID(),actorUserId:actor,action,metadata:metadata as Prisma.InputJsonValue}})}
/** Immutable request intent, not the current mutable entry policy. Old audit
 * rows are read as evidence and never rewritten; unverifiable scope is a conflict. */
export async function readStandardApprovalIntent(tx:Db,row:StandardRelease){
 const frozen=row.snapshot.reference.approvals as Array<{requestId?:string;versions?:string;actorId?:string;allowedProducts?:unknown;reason?:unknown}>
 let evidence=frozen.find(a=>a.requestId===row.id&&a.versions===row.combination_hash&&a.actorId===row.approved_by&&a.allowedProducts!==undefined)
 if(!evidence){
  const events=await tx.$queryRaw<Array<{metadata:typeof evidence;actor_user_id:string}>>`SELECT metadata,actor_user_id FROM survey_events
   WHERE action='STANDARD_TRIPLET_APPROVED' AND metadata->>'releaseId'=${row.id} ORDER BY created_at,id LIMIT 2`
  if(events.length===1&&events[0].actor_user_id===row.approved_by){
   const metadata=events[0].metadata as {allowedProducts?:unknown;reason?:unknown;combinationHash?:string}|undefined
   if(metadata?.combinationHash===row.combination_hash)evidence=metadata
  }
 }
 if(!evidence||typeof evidence.reason!=='string')fail(409,'原批准入口范围缺少可核验证据；请核对历史审批并使用正式入口范围调整流程')
 try{return {products:exactStandardCombinationEntryProducts(evidence!.allowedProducts),reason:evidence!.reason}}
 catch{ return fail(409,'原批准入口范围缺少可核验证据；请核对历史审批并使用正式入口范围调整流程') }
}
export type StandardApprovalInput=Selection&{requestId:string;expectedCombinationHash:string;reason:string;allowedProducts?:unknown}
export type GitScalePublication = {source:'SYSTEM_GIT_RELEASE';gitCommitSha:string;releaseKey:string;replaces?:string;reviewNote?:string}
export type ScalePublishContext = {actor:string} & (
 {source:'ADMIN_UI';proof?:AdminSessionProof;inheritedAssetKeys?:readonly string[]}
 | GitScalePublication
)
/** Shared approval transaction for registry selections and imported drafts. */
async function persistStandardTripletApproval(tx:Prisma.TransactionClient,actor:string,input:StandardApprovalInput,triplet:Triplet,products:ReturnType<typeof exactStandardCombinationEntryProducts>,git?:GitScalePublication){
 if(triplet.combinationHash!==input.expectedCombinationHash)fail(409,'组合预览已变化')
 if(input.toolKey!==triplet.toolKey||input.CONTENT!==triplet.parts.CONTENT.hash||input.PARAMETERS!==triplet.parts.PARAMETERS.hash||input.REPORT!==triplet.parts.REPORT.hash)fail(409,'三份版本与发布清单不一致')
 if(triplet.blockers.length)fail(409,triplet.blockers.join('；'))
 if(products.includes('SURVEY')&&(triplet.definition.items.length>500||triplet.definition.display.randomizeItems||triplet.definition.items.some(i=>i.type!=='single'||i.randomizeOptions)))fail(409,'所选内容超出Survey播放器的题型或题量能力')
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'survey-standard:'+triplet.combinationHash}))`
  const prior=await tx.$queryRaw<StandardRelease[]>`SELECT * FROM survey_standard_releases WHERE id=${input.requestId} OR combination_hash=${triplet.combinationHash} FOR UPDATE`
  if(prior.length){
   if(prior.some(r=>r.id===input.requestId&&r.combination_hash!==triplet.combinationHash))fail(409,'请求编号已用于另一份版本组合')
   const existing=prior.find(r=>r.combination_hash===triplet.combinationHash)!,intent=await readStandardApprovalIntent(tx,existing)
   if(canonicalHash(intent.products)!==canonicalHash(products))fail(409,'该组合已按其他入口范围批准；请使用正式入口范围调整流程，不可通过审批重试扩展范围')
   if(existing.id===input.requestId&&(existing.approved_by!==actor||intent.reason!==input.reason))fail(409,'请求编号已用于另一项审批意图')
   return existing.id
  }
  await materializeImportedContent(tx,triplet,actor)
  for(const set of [...triplet.references].sort((left,right)=>left.referenceVersion.localeCompare(right.referenceVersion))){
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'standard-parameter:'+triplet.toolKey+':'+set.referenceVersion}))`
   const existing=await tx.assessmentReferenceSet.findUnique({where:{instrumentType_instrumentKey_referenceVersion:{instrumentType:'SCALE',instrumentKey:triplet.toolKey,referenceVersion:set.referenceVersion}}})
   if(existing&&canonicalHash(existing.definition)!==canonicalHash(set))fail(409,'参数正式版本已有不同内容：'+set.referenceVersion)
   if(git&&existing&&existing.status!=='ACTIVE'&&triplet.definition.referencePolicy.type==='declared'
     &&triplet.definition.referencePolicy.selections.some(selection=>selection.referenceVersion===set.referenceVersion))fail(409,'所选正式参数版本已停用：'+set.referenceVersion)
   if(!existing)await tx.assessmentReferenceSet.create({data:{instrumentType:'SCALE',instrumentKey:triplet.toolKey,referenceVersion:set.referenceVersion,status:set.status,definition:set as unknown as Prisma.InputJsonValue}})
  }
  for(const p of Object.values(triplet.parts).sort((a,b)=>a.axis.localeCompare(b.axis))){
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'survey-axis:'+triplet.toolKey+':'+p.axis+':'+p.version}))`
   const rows=await tx.$queryRaw<Array<{version:string;content_hash:string}>>`SELECT version,content_hash FROM survey_standard_versions
    WHERE tool_key=${triplet.toolKey} AND axis=${p.axis} AND (version=${p.version} OR content_hash=${p.hash}) FOR SHARE`
   if(rows.some(row=>row.version===p.version&&row.content_hash!==p.hash))fail(409,p.axis+' 同一版本号已有不同内容，请使用新版本')
   if(rows.some(row=>row.content_hash===p.hash&&row.version!==p.version))fail(409,p.axis+' 相同内容已有正式版本号，请沿用原版本')
   if(!rows.length)await tx.$executeRaw`INSERT INTO survey_standard_versions(id,tool_key,axis,version,content_hash,payload,source_version,reference,created_by) VALUES(${randomUUID()},${triplet.toolKey},${p.axis},${p.version},${p.hash},${JSON.stringify(p.payload)}::jsonb,${p.sourceVersion},${JSON.stringify(p.reference)}::jsonb,${actor})`
  }
  const reference={...triplet.reference,approvals:[...triplet.reference.approvals,{actorId:actor,decision:'APPROVED',reason:input.reason,requestId:input.requestId,at:new Date().toISOString(),versions:input.expectedCombinationHash,allowedProducts:products,
    ...(git?{gitRelease:git}:{})}]}
  const snapshot={...triplet,reference}
  await tx.$executeRaw`INSERT INTO survey_standard_releases(id,tool_key,combination_hash,snapshot,reference,state,approved_by) VALUES(${input.requestId},${triplet.toolKey},${triplet.combinationHash},${JSON.stringify(snapshot)}::jsonb,${JSON.stringify(reference)}::jsonb,'APPROVED',${actor})`
  await approveStandardCombinationEntryPolicies(tx,{resourceKey:'standard-release:'+input.requestId,fingerprint:triplet.combinationHash},products,actor,input.reason)
  await audit(tx,actor,'STANDARD_TRIPLET_APPROVED',{releaseId:input.requestId,combinationHash:triplet.combinationHash,reason:input.reason,allowedProducts:products,scope:'PRODUCT_ENTRIES',researcherGrantsCreated:0,
   ...(git?{gitRelease:git}:{})})
  return input.requestId
}
export async function assertGitScalePublisher(tx:Db,actor:string){
 if(!await isProvisionedGitScalePublisher(tx,actor))fail(403,'Git 量表发布需要 SYSTEM_GIT_RELEASE 部署身份')
}

/** Shared transaction for exact admin selections, component import, and Git sync.
 * The HTTP adapter supplies recent MFA. The deployment adapter supplies the
 * separately configured service identity and authoritative Git revision. */
export async function publishScaleRelease(tx:Prisma.TransactionClient,input:StandardApprovalInput,triplet:Triplet,context:ScalePublishContext){
 const git=context.source==='SYSTEM_GIT_RELEASE'
 if(git)await assertGitScalePublisher(tx,context.actor)
 else await assertStandardSystem(tx,context.actor,context.proof)
 const products=exactStandardCombinationEntryProducts(input.allowedProducts)
 const gitOrigin=git?{source:context.source,gitCommitSha:context.gitCommitSha,releaseKey:context.releaseKey,
  ...(context.replaces?{replaces:context.replaces}:{}),...(context.reviewNote?{reviewNote:context.reviewNote}:{})}:undefined
 const id=await persistStandardTripletApproval(tx,context.actor,input,triplet,products,gitOrigin)
 const row=await standardReleaseRow(tx,id,true)
 if(row.state!=='APPROVED')return stateView(row)
 const media=[...scaleAssessmentMediaReferences(triplet.definition),...selectedStandardReport(triplet.parts.REPORT.payload).assetRefs.map(asset=>({assetId:asset.assetId,contentHash:asset.sha256,mimeType:asset.mediaType}))]
 const inherited=new Set(git?[]:context.inheritedAssetKeys)
 if(git||context.inheritedAssetKeys!==undefined)for(const asset of new Map(media.map(asset=>[asset.assetId,asset])).values()){
  if(!inherited.has(canonicalHash(asset)))await authorizedTrainingMaterial(tx,context.actor,asset.assetId)
 }
 await retainAssessmentAssetReferences({owner:{entityType:'AssessmentPublishedDefinition',entityId:'STANDARD_COMBINATION:'+triplet.combinationHash,field:'media'},references:media,db:tx})
 await ensureStandardNativeScale(tx,context.actor,triplet,products.some(product=>product!=='SURVEY'))
 return writeStandardTrial(tx,context.actor,row,!git)
}
export async function approveStandardTriplet(actor:string,input:Selection&{requestId:string;expectedCombinationHash:string;reason:string;allowedProducts?:unknown},proof?:AdminSessionProof){
 const triplet=await previewStandardTriplet(prisma,actor,input)
 return prisma.$transaction(tx=>publishScaleRelease(tx,input,triplet,{actor,source:'ADMIN_UI',proof}),{timeout:15000})
}
export function computeStandardTrial(triplet:Triplet,releaseId:string){
 if(databaseContentSource(triplet.parts.CONTENT)||triplet.parts.REPORT.reference.metadata.gitAsset||selectedStandardReport(triplet.parts.REPORT.payload).template)return computeDeclaredStandardTrial(triplet)
 const snapshot=tripletSnapshot(triplet,releaseId),display=snapshot.displayDefinition as ReturnType<typeof import('./catalog-scale.presentation')['canonicalScalePresentation']>['display']
 const unit={draftId:releaseId,instrumentKey:'trial-scale',kind:'SCALE' as const,title:triplet.title,draftRevision:1,sourceDigest:snapshot.definitionDigest,scoringDigest:snapshot.scoringDigest,compiledDefinition:snapshot.compiledDefinition,displayDefinition:snapshot.displayDefinition,sourceAnswerMapping:snapshot.answerMapping}
 const publication={schemaVersion:1,purpose:'RESEARCH_ONLY',projectId:'isolated-trial',waveId:'isolated-trial',collectionMode:'SINGLE_UNLINKED',consentVersion:1,linkageNoticeConfirmed:false,consentDigest:canonicalHash('SYNTHETIC_TRIAL'),runtimeStatus:'SURVEY_FINAL_V1',units:[unit]} as ResearchFrozenPublication
 return [0,.5,1].map((fraction,caseIndex)=>{
  const answers=Object.fromEntries(display.items.map(item=>[item.itemKey,item.responseOptions[Math.floor((item.responseOptions.length-1)*fraction)].optionKey]))
  const timings=Object.fromEntries(display.items.map(item=>[item.itemKey,{schemaVersion:1,firstResponseMs:1000,activeTimeMs:1500,changeCount:0,visits:1,revisitCount:0,interrupted:false,recoveredWithoutClock:false}]))
  const calculated=computeSurveyFinal(publication,{'trial-scale':answers},null,undefined,'FINAL',{'trial-scale':timings}),score=calculated.units[0].privateScoring as ReturnType<typeof import('../scale/scale-scoring')['scoreScale']>
  if(!score?.scores.length||score.scores.some(s=>s.status!=='calculated'||typeof s.value!=='number'||!Number.isFinite(s.value)))throw new Error('试运行未产生完整有效分数')
  const references:ReportReferenceFact[]=score.scores.flatMap(s=>resolveScaleReference({policy:triplet.definition.referencePolicy,references:triplet.references,instrumentKey:triplet.toolKey,instrumentVersion:triplet.instrumentVersion,scoringVersion:triplet.definition.scoring.scoringVersion,score:s,measurementHash:hashScaleDefinition(triplet.definition)}).map(r=>({metricKey:s.key,referenceKind:r.referenceKind,status:r.status==='available'?'AVAILABLE' as const:'UNAVAILABLE' as const,bandKey:r.criterionBand?.key??null,reason:r.unavailableReason==='missing_context'?'MISSING_CONTEXT':r.unavailableReason})))
  const report=triplet.template?renderDeclaredReport(triplet.template,score.scores.map(s=>({metricKey:s.key,value:s.value,unit:'points',status:'INTERPRETABLE' as const})),references):null
  if(triplet.template&&(!report?.blocks.length||!report.blocks.some(b=>(b as {type:string}).type==='METRIC')))throw new Error('试运行未产生有效报告')
  const value={caseIndex,answers,scores:calculated,report}
  return {...value,recordHash:canonicalHash(value)}
 })
}
async function writeStandardTrial(tx:Prisma.TransactionClient,actor:string,row:StandardRelease,keepFailedApproval:boolean){
 const runId=randomUUID()
 const id=row.id
 await tx.$executeRaw`UPDATE survey_standard_releases SET state='TRIAL_RUNNING',version=version+1,latest_trial=${runId},lease_until=clock_timestamp()+interval '60 seconds',blockers='[]',updated_at=clock_timestamp() WHERE id=${id}`
 await audit(tx,actor,'STANDARD_TRIAL_STARTED',{releaseId:id,runId})
 // Save failure details for the existing admin retry workflow. Git publication
 // is atomic with its predecessor handoff and rolls back the whole tool on error.
 if(keepFailedApproval)await tx.$executeRaw`SAVEPOINT standard_scale_trial`
 try{
  const results=computeStandardTrial(row.snapshot,id)
  const trialMeasurement=await publishContentRelease(tx,scaleMeasurementRelease({localId:'trial:'+id,version:row.snapshot.parts.CONTENT.hash,instrumentVersion:row.snapshot.instrumentVersion,definition:row.snapshot.definition,instrumentClass:'STANDARD',scope:{kind:'PRIVATE',ownerId:row.approved_by,product:'SURVEY',resourceId:'standard-trial:'+runId},provenance:{syntheticTrial:true,runId}}),actor)
  if(trialMeasurement.layer!=='MEASUREMENT')throw new Error('试运行测量记录类型错误')
  await copyTripletContent(tx,row.snapshot,trialMeasurement,actor)
  for(const c of results)await tx.$executeRaw`INSERT INTO survey_standard_trials(id,release_id,run_id,case_index,answers,scores,report,record_hash) VALUES(${randomUUID()},${id},${runId},${c.caseIndex},${JSON.stringify(c.answers)}::jsonb,${JSON.stringify(c.scores)}::jsonb,${JSON.stringify(c.report)}::jsonb,${c.recordHash})`
  const readback=await tx.$queryRaw<Array<{case_index:number;answers:unknown;scores:unknown;report:unknown;record_hash:string}>>`SELECT * FROM survey_standard_trials WHERE release_id=${id} AND run_id=${runId} ORDER BY case_index`
  if(readback.length!==results.length||readback.some((c,i)=>c.case_index!==i||c.record_hash!==results[i].recordHash||canonicalHash({caseIndex:c.case_index,answers:c.answers,scores:c.scores,report:c.report})!==c.record_hash))throw new Error('数据库回读与试运行结果不一致')
  const measurement=await publishContentRelease(tx,standardCombinationMeasurementInput(row),actor)
  if(measurement.layer!=='MEASUREMENT'||measurement.status!=='PUBLISHED')throw new Error('内容发布版本当前不能用于新增使用')
  await tx.$executeRaw`UPDATE survey_standard_releases SET state='ONLINE',version=version+1,lease_until=NULL,measurement_release=${JSON.stringify({releaseId:measurement.releaseId,contentHash:measurement.contentHash})}::jsonb,blockers='[]',updated_at=clock_timestamp() WHERE id=${id}`
  await activateImportedContent(tx,row.snapshot,actor)
  const intent=await readStandardApprovalIntent(tx,row)
  await audit(tx,actor,'STANDARD_TRIAL_PASSED_ONLINE',{releaseId:id,runId,caseCount:results.length,databaseReadback:true,allowedProducts:intent.products,scope:'PRODUCT_ENTRIES',researcherGrantsCreated:0})
  if(keepFailedApproval)await tx.$executeRaw`RELEASE SAVEPOINT standard_scale_trial`
 }catch(e){
  if(!keepFailedApproval)throw e
  await tx.$executeRaw`ROLLBACK TO SAVEPOINT standard_scale_trial`
  await tx.$executeRaw`RELEASE SAVEPOINT standard_scale_trial`
  const message=e instanceof Error?e.message:'试运行失败'
  await tx.$executeRaw`UPDATE survey_standard_releases SET state='TRIAL_FAILED',version=version+1,lease_until=NULL,blockers=${JSON.stringify([message])}::jsonb,updated_at=clock_timestamp() WHERE id=${id}`
  await audit(tx,actor,'STANDARD_TRIAL_FAILED',{releaseId:id,runId,message})
 }
 return stateView(await standardReleaseRow(tx,id))
}
export async function runStandardTrial(actor:string,id:string,expectedVersion:number,proof?:AdminSessionProof){
 return prisma.$transaction(async tx=>{
  await assertStandardSystem(tx,actor,proof)
  const row=await standardReleaseRow(tx,id,true)
  if(row.version!==expectedVersion)fail(409,'审批或试运行版本已变化，请刷新')
  if(row.state==='ONLINE'||row.state==='WITHDRAWN')fail(409,'该状态不能重复试运行')
  if(row.state==='TRIAL_RUNNING'&&row.lease_until&&row.lease_until>new Date())fail(409,'该版本仍在试运行，请稍后刷新')
  return writeStandardTrial(tx,actor,row,true)
 },{timeout:15000})
}
export async function withdrawStandardTriplet(actor:string,id:string,version:number,reason:string,proof?:AdminSessionProof){
 return prisma.$transaction(async tx=>{await assertStandardSystem(tx,actor,proof);const row=await standardReleaseRow(tx,id,true);if(row.version!==version||row.state!=='ONLINE')fail(409,'上线状态已变化');await tx.$executeRaw`UPDATE survey_standard_releases SET state='WITHDRAWN',version=version+1,updated_at=clock_timestamp() WHERE id=${id}`;await audit(tx,actor,'STANDARD_TRIPLET_WITHDRAWN',{releaseId:id,reason,preserveHistory:true});return {withdrawn:true}})
}
