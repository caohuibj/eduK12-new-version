import {randomUUID} from 'node:crypto'
import {cpSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {syncFormGitReleases} from '../../modules/form/git-release'
import {ensureGitScalePublisher} from '../../modules/scale/onboarding/git-release-actor'
import express from 'express'
import type {Server} from 'node:http'
import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest'
import {prisma as db} from '../../config/database'
import {integrationDatabaseUrl,requireIsolatedReleaseDatabase} from './integration-env'
import * as tools from '../../modules/education-tools/private-tool.service'
import {compileResearchScale} from '../../modules/survey/builder.compiler'
import {createHuiteacherTarget,createHuiteacherEvent,transitionHuiteacherEvent} from '../../modules/huiteacher/evaluation.service'
import {inviteHuiteacherObserver,acceptHuiteacherObserver,revokeHuiteacherObserver,createHuiteacherObservation,myHuiteacherFieldAssignments} from '../../modules/huiteacher/observer.service'
import {bindFieldComposition} from '../../modules/huiteacher/fieldComposition.service'
import {releaseHuiteacherFieldFeedback,readOwnHuiteacherFieldFeedback} from '../../modules/huiteacher/fieldFeedback.service'
import fieldRouter from '../../modules/huiteacher/fieldComposition.routes'
import fieldFormRouter from '../../modules/huiteacher/fieldForm.routes'
import observerRouter from '../../modules/huiteacher/observer.routes'
import {generateToken} from '../../utils/jwt'
import {csrfProtection} from '../../middleware/csrf'
import {HUITEACHER_AUTH_COOKIE_NAME,HUITEACHER_CSRF_COOKIE_NAME,CSRF_HEADER_NAME} from '../../utils/authCookies'
import {preparePrivateScaleSharing,submitPrivateScaleSharing} from '../../modules/education-tools/private-tool.sharing.service'
import {review as reviewLibrary} from '../../modules/scale-library-governance/service'
import {grantEducationPublicUseInTransaction} from '../../modules/scale-library-governance/education-distribution-public'
import {revokeUse} from '../../modules/scale-library-governance/distribution'
import {createDraft,updateDraft} from '../../modules/survey/builder.service'
import {submitOwnedSurveyTool,approveGovernedTool} from '../../modules/survey/governed-tool.service'
import {issueAdminContentRoot,revokeAdminContentGrant} from '../../modules/measurement-content/admin-authority.service'
import {educationPublicSourceKey} from '../../modules/education-tools/public-source.identity'
import {listEducationPublicSources} from '../../modules/education-tools/public-source.catalog'
import {listEducationLibrarySources} from '../../modules/education-tools/library-source.catalog'
import {readEducationPublicFormPreview} from '../../modules/education-tools/public-source.preview'
import {readEducationLibraryScalePreview} from '../../modules/education-tools/library-source.preview'
import {setupEducationRuntimeActors,setupEducationLibraryRuntimeFixture} from './educationLibraryRuntimeFixture'
const url=integrationDatabaseUrl('RELEASE_INTEGRATION_DATABASE_URL'),suite=url?describe:describe.skip
// Runs on an explicitly selected migrated disposable real PG. No production access,
// fake relational assignment or test-only execution protocol is introduced.
suite('Teacher explicit expert Scale/Form field questionnaire (real PostgreSQL)',()=>{
 let server:Server,base:string
 beforeAll(async()=>{
  requireIsolatedReleaseDatabase(url!);vi.stubEnv('DATA_ENCRYPTION_KEY',process.env.DATA_ENCRYPTION_KEY??'55'.repeat(32))
  vi.stubEnv('SURVEY_WORKSPACE_ENABLED','true');vi.stubEnv('SURVEY_PUBLICATION_ENABLED','true')
  const app=express();app.use(express.json());app.use('/api',csrfProtection)
  app.use('/api/huiteacher/field-assessments',fieldRouter);app.use('/api/huiteacher',fieldFormRouter,observerRouter)
  app.use((error:any,_req:any,res:any,_next:any)=>res.status(error.statusCode??500).json({code:error.code,message:error.message}))
  server=await new Promise<Server>(resolve=>{const listener=app.listen(0,'127.0.0.1',()=>resolve(listener))})
  base=`http://127.0.0.1:${(server.address() as {port:number}).port}/api/huiteacher`
 })
 afterAll(async()=>{server?.closeAllConnections();if(server)await new Promise<void>(resolve=>server.close(()=>resolve()));vi.unstubAllEnvs();await db.$disconnect()})
 async function request(userId:string,path:string,body?:unknown,mfa:'fresh'|'stale'|'missing'='fresh'){
  const user=await db.user.findUniqueOrThrow({where:{id:userId}}),csrf='synthetic-expert-csrf'
  const token=generateToken({userId,username:user.username,role:user.role,accountDomain:'SCHOOL',sessionProduct:'HUITEACHER',tokenVersion:user.tokenVersion,...(mfa==='missing'?{}:{mfaVerifiedAt:Math.floor(Date.now()/1000)-(mfa==='stale'?600:0)})})
  const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',cookie:`${HUITEACHER_AUTH_COOKIE_NAME}=${token}; ${HUITEACHER_CSRF_COOKIE_NAME}=${csrf}`,[CSRF_HEADER_NAME]:csrf},...(body===undefined?{}:{body:JSON.stringify(body)})})
  const value:any=await response.json();return {status:response.status,value,data:value.data}
 }
 it.each(['PRIVATE','PUBLIC_LIBRARY'] as const)('%s uses the actual expert/teacher, exact frozen source, current U at NEW entry and independently audited evidence',async provider=>{
  const makeUser=()=>db.user.create({data:{username:'p4_'+randomUUID().replace(/-/g,''),passwordHash:'synthetic-only',accountDomain:'SCHOOL',role:'TEACHER',teacherApproved:true}})
  const [manager,teacher,expert,outsider]=await Promise.all([makeUser(),makeUser(),makeUser(),makeUser()])
  const org=await db.organization.create({data:{id:randomUUID(),name:'Synthetic P4 '+randomUUID(),productDomain:'SCHOOL',createdByUserId:manager.id}})
  const member=async(userId:string)=>{
   const membership=await db.organizationMembership.create({data:{id:randomUUID(),organizationId:org.id,userId}})
   await db.organizationPersonaGrant.create({data:{id:randomUUID(),organizationId:org.id,membershipId:membership.id,persona:'TEACHER',grantedByUserId:manager.id}});return membership
  }
  const admin=await member(manager.id);await member(teacher.id)
  await db.educationProductEntitlement.create({data:{organizationId:org.id,product:'HUITEACHER',status:'ACTIVE',grantedByUserId:manager.id}})
  await db.educationProductRoleGrant.create({data:{id:randomUUID(),organizationId:org.id,membershipId:admin.id,product:'HUITEACHER',role:'PRODUCT_ADMIN',grantedByUserId:manager.id}})
  const target=await createHuiteacherTarget({organizationId:org.id,actorUserId:manager.id,kind:'PERSON',name:'Verified observed teacher',subjectUserId:teacher.id})
  const event=await createHuiteacherEvent({organizationId:org.id,actorUserId:manager.id,targetId:target.id,kind:'CLASSROOM',title:'Explicit expert observation'})
  const context={entry:'TEACHER' as const,organizationId:org.id,principal:{userId:manager.id,accountDomain:'SCHOOL' as const}}
  const fixed=async(kind:'SCALE'|'FORM'|'COMPOSITION',title:string,definition:unknown)=>{
   const draft=await tools.createPrivateTool(context,{kind,title}),saved=await tools.updatePrivateTool(context,draft.id,{expectedRevision:1,title,definition})
   return tools.freezePrivateTool(context,draft.id,{expectedRevision:saved.revision,expectedContentHash:saved.contentHash})
  }
  const native=compileResearchScale('Expert support',{schemaVersion:1,presentationMode:'ONE_BY_ONE',respondentType:'teacher_self_report',aggregation:'mean',responseOptions:[{optionKey:'zero',label:'未观察到',score:0},{optionKey:'one',label:'观察到',score:1}],dimensions:[{dimensionKey:'support',label:'支持',direction:'descriptive'}],items:[{itemKey:'q',prompt:'教师提供课堂支持',required:true,reverse:false,dimensionKeys:['support']}]})
  // New authored native source declaration, before freeze; never relabel a V1
  // publication or extend the shared Survey SELF draft contract.
  native.respondentType='expert_report';native.report.audienceContract={schemaVersion:1,respondent:'OBSERVER_REPORT',audience:'teacher',locale:'zh-CN'}
  const formDefinition={schemaVersion:2,pages:[{pageKey:'p',title:'观察证据',questions:[{itemKey:'comment',type:'LONG_TEXT',prompt:'正式专家证据',required:true,options:[],rows:[],maxLength:120}]}]}
  const [scale,form]=[await fixed('SCALE','Expert support',native),await fixed('FORM','Professional observations',formDefinition)]
  let sources=[scale,form].map(version=>({provider:'PRIVATE_VERSION',kind:version.kind,versionId:version.id,contentHash:version.contentHash})),revokeSources:undefined|(()=>Promise<void>)
  if(provider==='PUBLIC_LIBRARY'){
   const system=await db.user.create({data:{username:'p4_sys_'+randomUUID(),passwordHash:'synthetic-only',accountDomain:'TRAINING',role:'ADMIN',platformRole:'SYSTEM_ADMIN'}})
   const expertApplicability={schemaVersion:2,administrations:[{population:'TEACHER',responseMode:'EXPERT_REPORT',targetKind:'PERSON'}]},proof=()=>({tokenVersion:system.tokenVersion,adminVerifiedAt:Math.floor(Date.now()/1000),adminSessionId:'synthetic-p4-public-source'})
   const prepared=await preparePrivateScaleSharing(context,scale.toolId,scale.id,{contentHash:scale.contentHash})
   const application=await submitPrivateScaleSharing(context,scale.toolId,scale.id,{requestId:randomUUID(),contentHash:scale.contentHash,releaseId:prepared.releaseId,educationExpertApplicability:expertApplicability,
    metadata:{title:'Synthetic expert library',author:'Synthetic expert author',copyright:'Self authored and shared for bound use',applicability:'Expert observation of Teacher PERSON only',scoringDescription:'Fixed independent descriptive mean',reportDescription:'Fixed observer descriptive report only'}})
   const approved=await reviewLibrary(system.id,application.id,{expectedVersion:1,decision:'APPROVE',reason:'Synthetic explicit expert source',allowedProducts:['TRAINING']})
   const entryId=approved.entryId!,libraryGrant=await db.$transaction(tx=>grantEducationPublicUseInTransaction(tx,system.id,entryId,{requestId:randomUUID(),releaseId:prepared.releaseId,contentHash:prepared.contentHash,
    product:'TEACHER',organizationId:org.id,scopeKind:'USER',userId:manager.id}))
   const author=await db.user.create({data:{username:'p4_pub_'+randomUUID(),passwordHash:'synthetic-only',accountDomain:'SURVEY'}}),login='p4'+randomUUID().replace(/-/g,'').slice(0,18)
   await db.surveyAccount.create({data:{userId:author.id,loginName:login,normalizedLogin:login}})
   await db.surveyResearcherGrant.create({data:{userId:author.id,status:'ACTIVE',grantedBy:system.id}});await db.surveyMfaCredential.create({data:{userId:author.id,enabled:true,secretCipher:'synthetic'}})
   const project=await db.surveyProject.create({data:{id:randomUUID(),ownerUserId:author.id,title:'P4 synthetic expert public Form',collectionMode:'SINGLE_UNLINKED'}})
   const draft=await createDraft(author.id,project.id,{requestId:randomUUID(),instrumentKey:'expertform',kind:'FORM',title:'Public expert Form'}),saved=await updateDraft(author.id,project.id,draft.id,{revision:draft.revision,title:draft.title,definition:formDefinition})
   const publicForm=await submitOwnedSurveyTool(author.id,project.id,draft.id,{requestId:randomUUID(),revision:saved.revision,version:'expert-form-v2',statement:'Synthetic explicit author share',reference:{educationExpertApplicability:expertApplicability,language:'zh-CN'}})
   expect((await approveGovernedTool(system.id,publicForm.id,{expectedVersion:publicForm.version,hash:publicForm.hash,decision:'APPROVE',reason:'Synthetic fixed expert Form',allowedProducts:['SURVEY']},proof())).state).toBe('ONLINE')
   const publicGrant=await issueAdminContentRoot(system.id,proof(),{requestId:randomUUID(),expectedVersion:0,reason:'Synthetic exact expert Form U',grant:{subjectId:manager.id,
    scope:{product:'TEACHER',scopeKind:'ORGANIZATION',scopeId:org.id,resourceKind:'material',resourceKeys:[educationPublicSourceKey({kind:'FORM',id:publicForm.id,hash:publicForm.hash})]},capabilities:['material.use'],delegableCapabilities:[],remainingDelegationDepth:0,validFrom:new Date(Date.now()-60000).toISOString(),expiresAt:new Date(Date.now()+3600_000).toISOString()}})
   const library=await db.scaleLibrarySubmission.findUniqueOrThrow({where:{id:application.id},select:{snapshotHash:true}})
   sources=[{provider:'LIBRARY_SCALE',kind:'SCALE',versionId:entryId,contentHash:library.snapshotHash},{provider:'PUBLIC_FORM',kind:'FORM',versionId:publicForm.id,contentHash:publicForm.hash}]
   const filter={responseMode:'EXPERT_REPORT',targetKind:'PERSON'}
   expect((await listEducationLibrarySources(context,filter)).list).toEqual(expect.arrayContaining([expect.objectContaining({sourceId:entryId,allowedActions:['REFERENCE_FIXED_VERSION']})]))
   expect((await listEducationPublicSources(context,{...filter,kind:'FORM'})).list).toEqual(expect.arrayContaining([expect.objectContaining({sourceId:publicForm.id,allowedActions:['REFERENCE_FIXED_VERSION']})]))
   expect((await readEducationPublicFormPreview(context,publicForm.id,publicForm.hash,'EXPERT_REPORT','PERSON')).definition).toMatchObject(formDefinition)
   expect((await readEducationLibraryScalePreview(context,entryId,library.snapshotHash,'EXPERT_REPORT','PERSON')).kind).toBe('SCALE')
   expect((await listEducationLibrarySources(context,{responseMode:'EXPERT_REPORT',targetKind:'TEAM'})).list.find(row=>row.sourceId===entryId)?.allowedActions).toEqual([])
   await expect(readEducationPublicFormPreview(context,publicForm.id,publicForm.hash,'EXPERT_REPORT','TEAM')).rejects.toThrow('PUBLIC_FORM_EXPERT_DECLARATION_REQUIRED')
   revokeSources=async()=>{await revokeUse(system.id,libraryGrant.id,{expectedVersion:1,reason:'Synthetic no new expert library starts'});await revokeAdminContentGrant(system.id,proof(),publicGrant.grantId,{expectedVersion:1,reason:'Synthetic no new expert public Form starts'})}
  }
  const composition=await fixed('COMPOSITION','Expert ordinary questionnaire',{schemaVersion:2,adapterVersion:'2.0.0',administration:{population:'TEACHER',responseMode:'EXPERT_REPORT',targetKind:'PERSON'},instruction:'观察本次已核验教师',blocks:sources.map(source=>({blockId:randomUUID(),instruction:'',source}))})
  const campaign={organizationId:org.id,eventId:event.id,actorUserId:manager.id},binding={...campaign,privateComposition:{versionId:composition.id,contentHash:composition.contentHash}}
  await expect(bindFieldComposition({...binding,privateComposition:{...binding.privateComposition,contentHash:'f'.repeat(64)}})).rejects.toThrow()
  await expect(bindFieldComposition({...binding,actorUserId:expert.id})).rejects.toThrow()
  await bindFieldComposition(binding)
  await expect(db.huiteacherFieldEventForm.update({where:{organizationId_eventId:{organizationId:org.id,eventId:event.id}},data:{assessmentRef:{forged:true}}})).rejects.toThrow()
  const grant=await inviteHuiteacherObserver({...campaign,observerUserId:expert.id,role:'EXPERT',expiresAt:new Date(Date.now()+3600_000)})
  const startPath='/field-assessments/invitations/'+grant.id+'/start'
  expect((await request(expert.id,startPath,{})).status).toBe(403)
  await acceptHuiteacherObserver({userId:expert.id,invitationId:grant.id})
  await transitionHuiteacherEvent({...campaign,action:'OPEN',expectedVersion:event.version})
  expect(await db.organizationMembership.findFirst({where:{organizationId:org.id,userId:expert.id}})).toBeNull()
  expect((await request(teacher.id,startPath,{})).status).toBe(403);expect((await request(outsider.id,startPath,{})).status).toBe(403)
  expect((await request(expert.id,startPath,{subjectUserId:outsider.id})).status).toBe(400)
  const started=await request(expert.id,startPath,{});expect(started.status,JSON.stringify(started.value)).toBe(200)
  const oldParent=started.data.attemptId,oldPath='/field-assessments/assessment-composite-attempts/'+oldParent
  expect((await request(expert.id,startPath,{})).data).toMatchObject({attemptId:oldParent,replayed:true})
  expect(await db.compositeAssessmentAttempt.findUnique({where:{id:oldParent},select:{userId:true,subjectUserId:true,respondentUserId:true,respondentType:true,assignmentRef:true,episodeId:true,consentId:true}})).toEqual({userId:expert.id,subjectUserId:teacher.id,respondentUserId:expert.id,respondentType:'OBSERVER',assignmentRef:null,episodeId:null,consentId:null})
  await expect(db.compositeAssessmentAttempt.update({where:{id:oldParent},data:{subjectUserId:outsider.id}})).rejects.toThrow()
  const denial=await db.organizationAccessDeny.create({data:{id:randomUUID(),organizationId:org.id,userId:expert.id,permission:'HUITEACHER_ACCESS',reason:'Synthetic current product stop',deniedByUserId:manager.id}})
  expect((await request(expert.id,oldPath)).status).toBe(403)
  await db.organizationAccessDeny.update({where:{id:denial.id},data:{liftedAt:new Date(),liftedByUserId:manager.id}})
  expect((await request(expert.id,oldPath)).status).toBe(200)
  await revokeHuiteacherObserver({...campaign,observerUserId:expert.id});expect((await request(expert.id,oldPath)).status).toBe(403)
  await inviteHuiteacherObserver({...campaign,observerUserId:expert.id,role:'EXPERT',expiresAt:new Date(Date.now()+3600_000)})
  await acceptHuiteacherObserver({userId:expert.id,invitationId:grant.id})
  const next=await request(expert.id,startPath,{});expect(next.status,JSON.stringify(next.value)).toBe(200)
  const parent=next.data.attemptId,path='/field-assessments/assessment-composite-attempts/'+parent
  expect(parent).not.toBe(oldParent);expect((await request(expert.id,oldPath)).status).toBe(409)
  if(revokeSources){
   const fresh=await inviteHuiteacherObserver({...campaign,observerUserId:outsider.id,role:'EXPERT',expiresAt:new Date(Date.now()+3600_000)})
   await acceptHuiteacherObserver({userId:outsider.id,invitationId:fresh.id});await revokeSources()
   expect((await request(outsider.id,'/field-assessments/invitations/'+fresh.id+'/start',{})).status).toBe(403)
   expect((await request(expert.id,startPath,{})).data).toMatchObject({attemptId:parent,replayed:true})
  }
  expect((await request(teacher.id,path)).status).toBe(403)
  const note=await createHuiteacherObservation({organizationId:org.id,eventId:event.id,actorUserId:expert.id,kind:'FORMAL_FEEDBACK',content:'Explicitly released professional opinion'})
  const privateNote=await createHuiteacherObservation({organizationId:org.id,eventId:event.id,actorUserId:expert.id,kind:'PRIVATE_REFLECTION',content:'PRIVATE expert reflection'})
  const submitPath='/field-notes/'+note.id+'/submit',evidencePath='/organizations/'+org.id+'/evaluation-events/'+event.id+'/field-notes/'+note.id+'/form-evidence'
  expect((await request(expert.id,submitPath,{expectedRevision:1,assessmentAttemptId:parent})).status).toBe(409)
  expect(await db.huiteacherFieldFormEvidence.count({where:{recordId:note.id}})).toBe(0)
  for(let block=0;block<2;block++){
   const current=await request(expert.id,path+'?view=current-unit');expect(current.status,JSON.stringify(current.value)).toBe(200)
   const unit=current.data.currentItem,scaleUnit=unit.type==='SCALE',payload={submissionId:randomUUID(),attemptEpoch:current.data.attemptEpoch,definitionHash:unit.definitionHash,contextSnapshotHash:current.data.contextSnapshotHash,
    answers:scaleUnit?unit.scale.definition.items.map((question:any)=>({itemCode:question.itemCode,responseValue:'zero'})):unit.answers.map((question:any)=>({formItemId:question.formItemId,value:'EXPERT professional evidence'}))}
   const endpoint=path+(scaleUnit?'/items/'+unit.id+'/scale/submit?response=full':'/form-sections/'+unit.formSectionId+'/submit')
   const result=await request(expert.id,endpoint,payload);expect(result.status,JSON.stringify(result.value)).toBe(200)
   expect((await request(expert.id,endpoint,payload)).status).toBe(200)
   expect(JSON.stringify(result.data)).not.toMatch(/rawScore|interpretation|percentile/)
  }
  expect((await request(expert.id,path)).data.status).toBe('COMPLETED')
  expect((await request(expert.id,submitPath,{expectedRevision:1,assessmentAttemptId:parent,answers:{forged:'client recompute'}})).status).toBe(400)
  const committed=await request(expert.id,submitPath,{expectedRevision:1,assessmentAttemptId:parent});expect(committed.status,JSON.stringify(committed.value)).toBe(200)
  expect((await request(expert.id,submitPath,{expectedRevision:1,assessmentAttemptId:parent})).data).toMatchObject({replayed:true,status:'SUBMITTED'})
  const stored=await db.huiteacherFieldFormEvidence.findUniqueOrThrow({where:{recordId:note.id}})
  expect(stored).toMatchObject({attemptId:parent,attemptEpoch:1,formId:null,definitionDigest:null});expect(stored.finalHash).toMatch(/^[a-f0-9]{64}$/)
  expect(stored.answersCipher).not.toContain('EXPERT professional evidence')
  expect((await request(teacher.id,evidencePath)).status).toBe(403)
  expect((await request(manager.id,evidencePath,undefined,'missing')).status).toBe(401)
  expect((await request(manager.id,evidencePath,undefined,'stale')).status).toBe(403)
  const evidence=await request(manager.id,evidencePath);expect(evidence.status,JSON.stringify(evidence.value)).toBe(200)
  expect(evidence.data.units).toEqual(expect.arrayContaining([expect.objectContaining({kind:'FORM',items:expect.arrayContaining([expect.objectContaining({value:'EXPERT professional evidence'})])}),expect.objectContaining({kind:'SCALE',metrics:expect.arrayContaining([expect.objectContaining({value:0})])})]))
  expect(JSON.stringify(evidence.data)).not.toContain(expert.id);expect(JSON.stringify(evidence.data)).not.toContain('PRIVATE expert reflection')
  expect(await db.organizationGovernanceAudit.count({where:{organizationId:org.id,action:'HUITEACHER_FIELD_CANONICAL_EVIDENCE_READ'}})).toBeGreaterThan(0)
  expect((await readOwnHuiteacherFieldFeedback(teacher.id)).list).toHaveLength(0)
  await revokeHuiteacherObserver({...campaign,observerUserId:expert.id});expect((await request(expert.id,path)).status).toBe(403)
  expect((await request(manager.id,evidencePath)).status).toBe(200) // immutable historical accepted generation
  const open=await db.huiteacherEvaluationEvent.findUniqueOrThrow({where:{id:event.id}})
  await transitionHuiteacherEvent({...campaign,action:'CLOSE',expectedVersion:open.version})
  await releaseHuiteacherFieldFeedback({...campaign,sourceKind:'FORMAL_FEEDBACK',sourceId:note.id})
  const feedback=await readOwnHuiteacherFieldFeedback(teacher.id)
  expect(JSON.stringify(feedback)).toContain('Explicitly released professional opinion')
  expect(JSON.stringify(feedback)).not.toMatch(/EXPERT professional evidence|PRIVATE expert reflection|metrics|answersCipher|respondentUserId/)
  expect((await request(manager.id,evidencePath.replace(note.id,privateNote.id))).status).toBe(404)
 },90000)
 it('binds an explicit peer Form to an in-school colleague and rejects external peers and expert grants',async()=>{
  const f=await setupEducationRuntimeActors(db,'TEACHER'),organizationId=f.organizationId,manager=f.manager.userId
  const system=await db.user.create({data:{username:'sys_'+randomUUID(),passwordHash:'synthetic-only',accountDomain:'TRAINING',role:'ADMIN',platformRole:'SYSTEM_ADMIN'}})
  const proof={tokenVersion:system.tokenVersion,adminVerifiedAt:Math.floor(Date.now()/1000),adminSessionId:'synthetic-peer'}
  const publisher=await ensureGitScalePublisher(db),toolKey='ctqi_p_g05_mat_full'
  const root=mkdtempSync(join(tmpdir(),'frozen-peer-test-')),directory=join(root,toolKey)
  try{
   cpSync(join(__dirname,'../../modules/form/templates',toolKey),directory,{recursive:true})
   const indexPath=join(directory,'releases.json'),index=JSON.parse(readFileSync(indexPath,'utf8'))
   index.releases[0].state='ONLINE';writeFileSync(indexPath,JSON.stringify(index))
   await db.$transaction(tx=>syncFormGitReleases(root,tx,publisher,'a'.repeat(40)),{timeout:30000})
  }finally{rmSync(root,{recursive:true,force:true})}
  const [form]=await db.$queryRaw<Array<{id:string;hash:string}>>`SELECT id,snapshot_hash AS hash FROM survey_governed_tools
   WHERE tool_key=${'FORM:original:'+toolKey} AND tool_version='0.2.0' AND state='ONLINE'`
  await issueAdminContentRoot(system.id,proof,{requestId:randomUUID(),expectedVersion:0,reason:'Use the exact teacher peer form',grant:{
   subjectId:manager,scope:{product:'TEACHER',scopeKind:'ORGANIZATION',scopeId:organizationId,resourceKind:'material',resourceKeys:[educationPublicSourceKey({kind:'FORM',id:form.id,hash:form.hash})]},
   capabilities:['material.use'],delegableCapabilities:[],remainingDelegationDepth:0,validFrom:new Date(Date.now()-60000).toISOString(),expiresAt:new Date(Date.now()+3600000).toISOString(),
  }})
  const context={entry:'TEACHER' as const,organizationId,principal:{userId:manager,accountDomain:'SCHOOL' as const}}
  const draft=await tools.createPrivateTool(context,{kind:'COMPOSITION',title:'Peer observation'})
  const saved=await tools.updatePrivateTool(context,draft.id,{expectedRevision:draft.revision,title:draft.title,definition:{schemaVersion:2,adapterVersion:'2.0.0',administration:{population:'TEACHER',responseMode:'EXPERT_REPORT',targetKind:'PERSON'},instruction:'',blocks:[{blockId:randomUUID(),instruction:'',source:{provider:'PUBLIC_FORM',kind:'FORM',versionId:form.id,contentHash:form.hash}}]}})
  const fixed=await tools.freezePrivateTool(context,draft.id,{expectedRevision:saved.revision,expectedContentHash:saved.contentHash})
  const target=await createHuiteacherTarget({organizationId,actorUserId:manager,kind:'PERSON',name:'同校教师',subjectUserId:f.participantUserId})
  const event=await createHuiteacherEvent({organizationId,actorUserId:manager,targetId:target.id,kind:'CLASSROOM',title:'同行评教'})
  const scope={organizationId,eventId:event.id,actorUserId:manager}
  const binding=await bindFieldComposition({...scope,privateComposition:{versionId:fixed.id,contentHash:fixed.contentHash}})
  expect(binding.assessmentRef.observerRole).toBe('PEER')
  const user=()=>db.user.create({data:{username:'peer_'+randomUUID(),passwordHash:'synthetic-only',accountDomain:'SCHOOL',role:'TEACHER',teacherApproved:true}})
  const [peer,expert,external]=await Promise.all([user(),user(),user()])
  const member=await db.organizationMembership.create({data:{id:randomUUID(),organizationId,userId:peer.id}})
  const persona=await db.organizationPersonaGrant.create({data:{id:randomUUID(),organizationId,membershipId:member.id,persona:'TEACHER',grantedByUserId:manager}})
  const invite=async(id:string,role:'PEER'|'EXPERT')=>{
   const grant=await inviteHuiteacherObserver({...scope,observerUserId:id,role,expiresAt:new Date(Date.now()+3600000)})
   await acceptHuiteacherObserver({userId:id,invitationId:grant.id})
   return '/field-assessments/invitations/'+grant.id+'/start'
  }
  const peerPath=await invite(peer.id,'PEER'),expertPath=await invite(expert.id,'EXPERT')
  await expect(invite(external.id,'PEER')).rejects.toMatchObject({code:'HUITEACHER_FIELD_OBSERVER_NOT_ASSIGNED',statusCode:403})
  await expect(invite(f.participantUserId,'PEER')).rejects.toMatchObject({code:'HUITEACHER_FIELD_OBSERVER_NOT_ASSIGNED',statusCode:403})
  await transitionHuiteacherEvent({...scope,action:'OPEN',expectedVersion:event.version})
  expect((await request(expert.id,expertPath,{})).status).toBe(403)
  expect((await myHuiteacherFieldAssignments(peer.id)).list).toContainEqual(expect.objectContaining({eventId:event.id,peerQuestionnaire:true}))
  expect((await myHuiteacherFieldAssignments(expert.id)).list).toContainEqual(expect.objectContaining({eventId:event.id,peerQuestionnaire:false}))
  const start=await request(peer.id,peerPath,{})
  expect(start.status,JSON.stringify(start.value)).toBe(200)
  const path='/field-assessments/assessment-composite-attempts/'+start.data.attemptId
  expect((await request(peer.id,path)).status).toBe(200)
  const note=await createHuiteacherObservation({...scope,actorUserId:peer.id,kind:'FORMAL_FEEDBACK',content:'本节课的观察证据。'})
  const content=JSON.parse(readFileSync(join(__dirname,'../../modules/form/templates',toolKey,'0.2.0.json'),'utf8'))
  for(const page of content.definition.pages){
   const state=(await request(peer.id,path+'?view=current-unit')).data,unit=state.currentItem
   const answers=unit.answers.map((q:{formItemId:string},i:number)=>({formItemId:q.formItemId,value:page.questions[i].options[0]?.optionKey??'本节课的证据'}))
   const receipt=await request(peer.id,path+'/form-sections/'+unit.formSectionId+'/submit',{submissionId:randomUUID(),attemptEpoch:state.attemptEpoch,definitionHash:unit.definitionHash,contextSnapshotHash:state.contextSnapshotHash,answers})
   expect(receipt.status,JSON.stringify(receipt.value)).toBe(200)
  }
  const final=await request(peer.id,'/field-notes/'+note.id+'/submit',{expectedRevision:1,assessmentAttemptId:start.data.attemptId})
  expect(final.status,JSON.stringify(final.value)).toBe(200)
  expect(await db.huiteacherFieldFormEvidence.count({where:{recordId:note.id}})).toBe(1)
  await db.organizationPersonaGrant.update({where:{id:persona.id},data:{revokedAt:new Date()}})
  expect((await request(peer.id,path)).status).toBe(403)
 },90000)
 it('non-person expert observation uses only Form, preserves a null person subject and commits actual canonical evidence',async()=>{
  const f=await setupEducationLibraryRuntimeFixture({db,product:'TEACHER',trackCount:0,publish:false})
  const expert=await db.user.create({data:{username:'team-expert-'+randomUUID(),passwordHash:'synthetic-only',accountDomain:'SCHOOL',role:'TEACHER',teacherApproved:true}})
  const c={entry:'TEACHER' as const,organizationId:f.organizationId,principal:{userId:f.managerUserId,accountDomain:'SCHOOL' as const}}
  const fixed=async(kind:'FORM'|'COMPOSITION',definition:unknown)=>{
   const draft=await tools.createPrivateTool(c,{kind,title:'Synthetic team '+kind}),saved=await tools.updatePrivateTool(c,draft.id,{expectedRevision:1,title:draft.title,definition})
   return tools.freezePrivateTool(c,draft.id,{expectedRevision:saved.revision,expectedContentHash:saved.contentHash})
  }
  const leaf=await fixed('FORM',{schemaVersion:2,pages:[{pageKey:'team',title:'Team evidence',questions:[{itemKey:'q',type:'SHORT_TEXT',prompt:'Observed team process',required:true,options:[],rows:[]}]}]})
  const source=await fixed('COMPOSITION',{schemaVersion:2,adapterVersion:'2.0.0',administration:{population:'TEACHER',responseMode:'EXPERT_REPORT',targetKind:'TEAM'},instruction:'Observe the invited team',
   blocks:[{blockId:randomUUID(),instruction:'',source:{provider:'PRIVATE_VERSION',kind:'FORM',versionId:leaf.id,contentHash:leaf.contentHash}}]})
  const target=await createHuiteacherTarget({organizationId:f.organizationId,actorUserId:f.managerUserId,kind:'TEAM',name:'Synthetic invited team'})
  const event=await createHuiteacherEvent({organizationId:f.organizationId,actorUserId:f.managerUserId,targetId:target.id,kind:'TEACHING_RESEARCH',title:'Synthetic team expert observation'})
  const campaign={organizationId:f.organizationId,eventId:event.id,actorUserId:f.managerUserId}
  await bindFieldComposition({...campaign,privateComposition:{versionId:source.id,contentHash:source.contentHash}})
  const invitation=await inviteHuiteacherObserver({...campaign,observerUserId:expert.id,role:'EXPERT',expiresAt:new Date(Date.now()+3600000)})
  await acceptHuiteacherObserver({userId:expert.id,invitationId:invitation.id})
  await transitionHuiteacherEvent({...campaign,action:'OPEN',expectedVersion:event.version})
  const started=await request(expert.id,'/field-assessments/invitations/'+invitation.id+'/start',{})
  expect(started.status,JSON.stringify(started.value)).toBe(200)
  const parent=started.data.attemptId,path='/field-assessments/assessment-composite-attempts/'+parent
  expect(await db.compositeAssessmentAttempt.findUniqueOrThrow({where:{id:parent},select:{userId:true,subjectUserId:true,respondentUserId:true}}))
   .toEqual({userId:expert.id,subjectUserId:null,respondentUserId:expert.id})
  const current=await request(expert.id,path+'?view=current-unit'),item=current.data.currentItem
  expect(item.type).toBe('FORM_SECTION')
  const submitted=await request(expert.id,path+'/form-sections/'+item.formSectionId+'/submit',{submissionId:randomUUID(),attemptEpoch:current.data.attemptEpoch,definitionHash:item.definitionHash,contextSnapshotHash:current.data.contextSnapshotHash,
   answers:item.answers.map((question:any)=>({formItemId:question.formItemId,value:'Synthetic team professional evidence'}))})
  expect(submitted.status,JSON.stringify(submitted.value)).toBe(200);expect((await request(expert.id,path)).data.status).toBe('COMPLETED')
  const note=await createHuiteacherObservation({...campaign,actorUserId:expert.id,kind:'FORMAL_FEEDBACK',content:'Explicit team observation'})
  expect((await request(expert.id,'/field-notes/'+note.id+'/submit',{expectedRevision:1,assessmentAttemptId:parent})).status).toBe(200)
  expect(await db.huiteacherFieldFormEvidence.findUniqueOrThrow({where:{recordId:note.id}})).toMatchObject({attemptId:parent,attemptEpoch:1})
  expect(await db.organizationMembership.count({where:{organizationId:f.organizationId,userId:expert.id}})).toBe(0)
 },30000)
})
