import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import express from 'express'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { prisma as runtime } from '../../config/database'
import { decryptUnifiedRuntimePayload } from '../../modules/assessment-runtime/security'
import type { SituationalRawSubmissionPayloadV1 } from '../../modules/situational/situational-raw-submission'
import { csrfProtection } from '../../middleware/csrf'
import { teacherApiPath, teacherRequest, teacherStudyRoutes } from '../../modules/teacher-assessment/study.routes'
import { createWave } from '../../modules/survey/waves.service'
import { prepareWave, openWave } from '../../modules/survey/waves.publish'
import { createLinkedResearchIdentity, hashResearchCredential } from '../../modules/survey/identity.service'
import { generateToken } from '../../utils/jwt'
import { deriveSituationalAssignment } from '../../modules/situational/situation-assignment'
import { validateSituationalResearchCapture } from '../../modules/situational/situation-research-capture'
import { readWrittenDraft } from '../../modules/teacher-assessment/written-draft'
import { advanceSelfReportDraft, readSelfReportDraft, selfReportEvidence, reflectionFacts, resourceFacts } from '../../modules/teacher-assessment/self-report-draft'
import { compileStoryboardAssets } from '../../modules/teacher-assessment/storyboard-asset'
import type { StoryboardDraft } from '../../modules/teacher-assessment/storyboard-native'
import { loadTeacherBank } from '../../modules/teacher-assessment/release.manifest'
import { factsFromNativeChoices } from '../../modules/teacher-assessment/native-choice-facts'
import { compilePractice } from '../../modules/teacher-assessment/practice'
import { loadPracticeCatalog, type PracticeCatalog } from '../../modules/teacher-assessment/practice-delivery'
import { loadPublicationCatalog, type PublicationCatalog } from '../../modules/teacher-assessment/study-publication'
import { practiceSeeds, localPractice } from './practice-fixture'
import { catalog, cohortCatalog, cohortDraft, schedule, draft, digest } from './publication-fixture'

const url = process.env.TEACHER_STUDY_TEST_DATABASE_URL
const fixtureOwner = process.env.TEACHER_STUDY_FIXTURE_OWNER_URL
// Operators seed independent approvals. Every HTTP route still uses the configured application role.
const db = url && fixtureOwner ? new PrismaClient({datasources:{db:{url:fixtureOwner}}}) : runtime
describe.skipIf(!url)('teacher study publication through Survey HTTP and PostgreSQL',() => {
  let server: Server, origin: string, ownerId: string, projectId: string, organizationId: string, cookie: string
  const csrf = randomUUID()
  const fakePractice:PracticeCatalog={bankId:catalog.bankId,bankHash:digest,scenario:'A',practice:compilePractice('A',practiceSeeds,localPractice,digest),
    slots:new Map([['test-core',{...catalog.runtimes['test-core'],interactions:['SINGLE_CHOICE']}]])}
  let release:{publication:PublicationCatalog;delivery:PracticeCatalog}|undefined
  beforeAll(async() => {
    if (url !== process.env.DATABASE_URL) throw new Error('Explicit teacher integration database must match the application database')
    if (fixtureOwner) {
      const owner = new URL(fixtureOwner), app = new URL(url!)
      if (owner.host!==app.host || owner.pathname!==app.pathname || owner.username===app.username)
        throw new Error('Fixture owner and restricted application must use distinct roles on the same test database')
    }
    vi.stubEnv('SURVEY_WORKSPACE_ENABLED','true')
    vi.stubEnv('SURVEY_PUBLICATION_ENABLED','true')
    vi.stubEnv('DATA_ENCRYPTION_KEY','34'.repeat(32))
    vi.stubEnv('DATA_PSEUDONYM_KEY','52'.repeat(32))
    const user = await db.user.create({data:{username:'teacher-study-'+randomUUID(),accountDomain:'SURVEY',passwordHash:'synthetic-only'}})
    ownerId = user.id
    const login = 'r'+randomUUID().replace(/-/g,'').slice(0,18)
    await db.surveyAccount.create({data:{userId:ownerId,loginName:login,normalizedLogin:login}})
    await db.surveyResearcherGrant.create({data:{userId:ownerId,status:'ACTIVE',grantedBy:ownerId}})
    await db.surveyMfaCredential.create({data:{userId:ownerId,enabled:true,secretCipher:'synthetic-only'}})
    projectId = randomUUID()
    await db.surveyProject.create({data:{id:projectId,ownerUserId:ownerId,title:'Synthetic teacher study',collectionMode:'LINKED_WAVES'}})
    organizationId = randomUUID()
    await db.organization.create({data:{id:organizationId,name:'Synthetic integration organization',createdByUserId:ownerId}})
    await db.teacherProjectScope.create({data:{projectId,organizationId,authorizedOwnerId:ownerId,canAdminister:true,canPublish:false,
      audiencePolicyHash:digest,wavePlanRef:'synthetic-waves',authorityRef:'synthetic-project-approval'}})
    const token = generateToken({userId:ownerId,username:user.username,role:user.role,accountDomain:'SURVEY',tokenVersion:user.tokenVersion,mfaVerifiedAt:Math.floor(Date.now()/1000)})
    cookie = 'huisurvey_research_session='+token+'; huisurvey_research_csrf='+csrf
    const app = express()
    app.use(teacherApiPath,teacherRequest)
    app.use(express.json({limit:'2mb'}))
    app.use('/api',csrfProtection)
    app.use(teacherApiPath,teacherStudyRoutes(scenario => release?.publication ?? (scenario === 'C' ? cohortCatalog : catalog),()=>release?.delivery??fakePractice))
    server = createServer(app)
    await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve))
    origin = 'http://127.0.0.1:'+(server.address() as {port:number}).port+teacherApiPath
  })
  afterAll(async() => {
    if (server) await new Promise<void>(resolve => server.close(() => resolve()))
    if (db!==runtime) await db.$disconnect()
    await runtime.$disconnect()
    vi.unstubAllEnvs()
  })
  it.skipIf(!fixtureOwner)('locks the observed authority version while the runtime cannot provision or rewrite grants',async()=>{
    for (const table of ['teacher_project_scopes','teacher_study_approvals','teacher_participant_eligibility','teacher_early_wave_approvals','teacher_artifact_rating_assignments','teacher_artifact_rating_supervisors']) {
      const [row]=await runtime.$queryRaw<{readable:boolean;writable:boolean}[]>`SELECT has_table_privilege(${table},'SELECT') AS readable,
        (has_any_column_privilege(${table},'UPDATE') OR has_any_column_privilege(${table},'INSERT')
         OR has_table_privilege(${table},'DELETE,TRUNCATE,TRIGGER')) AS writable`
      expect(row).toEqual({readable:true,writable:false})
    }
    const [previous]=await db.$queryRaw<{tid:string;version:string}[]>`SELECT ctid::text AS tid,xmin::text AS version FROM teacher_project_scopes WHERE project_id=${projectId}`
    await runtime.$transaction(async tx=>{
      const [locked]=await tx.$queryRaw<{ok:boolean}[]>`SELECT public.teacher_lock_authority_row(tableoid,ctid,xmin) AS ok
        FROM teacher_project_scopes WHERE project_id=${projectId}`
      expect(locked.ok).toBe(true)
      await expect(db.$transaction(async owner=>{
        await owner.$executeRaw`SET LOCAL lock_timeout='150ms'`
        await owner.$executeRaw`UPDATE teacher_project_scopes SET can_publish=can_publish WHERE project_id=${projectId}`
      })).rejects.toMatchObject({meta:{code:'55P03'}})
    })
    await db.$executeRaw`UPDATE teacher_project_scopes SET can_publish=can_publish WHERE project_id=${projectId}`
    const [stale]=await runtime.$queryRaw<{ok:boolean}[]>`SELECT public.teacher_lock_authority_row('public.teacher_project_scopes',${previous.tid}::tid,${previous.version}::xid) AS ok`
    expect(stale.ok).toBe(false)
  })
  async function waitForWaiter(tx:import('@prisma/client').Prisma.TransactionClient,pid:number) {
    for (let i=0;i<100;i++) {
      const [state]=await tx.$queryRaw<{waiting:boolean}[]>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity a WHERE ${pid}::int=ANY(pg_blocking_pids(a.pid))) AS waiting`
      if (state.waiting) return
      await new Promise(resolve=>setTimeout(resolve,10))
    }
    throw new Error('Synthetic staff request did not reach the expected database lock')
  }
  async function post(path:string,body:unknown,key:string=randomUUID(),headers:Record<string,string>={},method='POST') {
    const result = await fetch(origin+path,{method,headers:{'Content-Type':'application/json',Cookie:cookie,
      'X-CSRF-Token':csrf,'Idempotency-Key':key,'X-Survey-Project-Id':projectId,...headers},body:JSON.stringify(body)})
    return {status:result.status,...await result.json()}
  }
  async function activeTeacherStudy(studyDraft = draft) {
    const {studyId}=(await post('/studies',studyDraft)).data
    const path='/studies/'+studyId
    const hash=(await post(path+'/validate',{})).data.manifestHash
    await db.teacherProjectScope.update({where:{projectId},data:{canPublish:true}})
    await db.teacherStudyApproval.create({data:{id:randomUUID(),studyId,recordRef:'test-approval',contactRef:'test-contact',manifestHash:hash}})
    expect((await post(path+'/activate',{expectedManifestHash:hash,approvalRecordRef:'test-approval',participantContactRef:'test-contact'})).status).toBe(200)
    return {studyId,path}
  }
  let intake:{waveId:string;entryToken:string}|undefined
  async function issuedParticipant() {
    if (!intake) {
      const tool=await db.surveyInstrumentDraft.create({data:{id:randomUUID(),projectId,instrumentKey:'syntheticintake',kind:'FORM',title:'Synthetic intake',
        definition:{schemaVersion:2,pages:[{pageKey:'intro',title:'Intake',questions:[{itemKey:'choice',type:'SINGLE',prompt:'Synthetic choice',required:true,
          options:[{optionKey:'one',label:'One'},{optionKey:'two',label:'Two'}]}]}]}}})
      const wave=await createWave(ownerId,projectId,{requestId:randomUUID(),title:'Synthetic intake',instrumentIds:[tool.id],
        consentText:'Synthetic test consent to link repeated participation. Participation is voluntary and withdrawal is available.',generalText:'Synthetic test',
        linkageNoticeConfirmed:true,allowNewParticipants:true})
      await prepareWave(ownerId,projectId,wave.id,wave.revision)
      const ready=await db.surveyWave.findUniqueOrThrow({where:{id:wave.id}})
      const opened=await openWave(ownerId,projectId,wave.id,ready.revision)
      const entry=new URLSearchParams(new URL(opened.researchUrl!,'http://survey.localhost').hash.slice(1)).get('entry')!
      intake={waveId:wave.id,entryToken:entry}
    }
    const {researchCode,accessCredential:secret}=await createLinkedResearchIdentity({projectId,...intake,consentVersion:1,consent:true})
    const person=await db.surveyParticipant.findUniqueOrThrow({where:{projectId_researchCode:{projectId,researchCode}}})
    const headers={Cookie:'huisurvey_research_csrf='+csrf,Authorization:'Bearer '+secret,'X-Survey-Research-Code':researchCode}
    return {person,headers,researchCode}
  }
  async function enrollVisit(path:string,cohortCode:string|null=null) {
    const actor=await issuedParticipant()
    await db.teacherParticipantEligibility.create({data:{id:randomUUID(),projectId,participantId:actor.person.id,cohortCode,evidenceRef:'synthetic-visit',
      synthetic:true,adultStatus:'ADULT',teachingStatus:'NEW_TEACHER',teachingMonths:6,readsChinese:true,ordinaryK12:true,
      currentlyTeaching:true,taughtInLastYear:true,verifiedAt:new Date()}})
    const result=await post(path+'/enroll',{consentAccepted:true,consentVersion:'1.0.0',eligibilityDeclarations:{adult:true,teachingStatus:'NEW_TEACHER'}},randomUUID(),actor.headers)
    expect(result.status).toBe(201)
    return {...actor,id:result.data.enrollmentId as string}
  }
  async function statusOf(attemptId:string,headers:Record<string,string>) {
    const res=await fetch(origin+'/attempts/'+attemptId,{headers})
    return {status:res.status,...await res.json()}
  }
  it('enforces Survey session, CSRF, project scope, strict body and the one MiB limit',async() => {
    for (const [headers,status] of [[{Cookie:'huisurvey_research_csrf='+csrf},401],[{'X-CSRF-Token':'wrong'},403],
      [{'X-Survey-Project-Id':randomUUID()},403],[{Origin:'https://example.invalid'},403]] as const) {
      const result = await post('/studies',draft,randomUUID(),headers)
      expect(result.status).toBe(status)
      expect(result.error.code).toBeTruthy()
      expect(result.requestId).toBeTruthy()
    }
    expect((await post('/studies',{...draft,ownerId})).status).toBe(422)
    expect((await post('/studies',{text:'x'.repeat(1048576)})).status).toBe(413)
  })
  it('keeps unlinked Survey projects in draft with a specific publication blocker',async() => {
    const unlinked=await db.surveyProject.create({data:{id:randomUUID(),ownerUserId:ownerId,title:'Synthetic single session',collectionMode:'SINGLE_UNLINKED'}})
    await db.teacherProjectScope.create({data:{projectId:unlinked.id,organizationId,authorizedOwnerId:ownerId,canAdminister:true,canPublish:true,
      audiencePolicyHash:digest,wavePlanRef:'test-wave',authorityRef:'test-scope'}})
    const headers={'X-Survey-Project-Id':unlinked.id}
    const result=await post('/studies',draft,randomUUID(),headers)
    expect(result.data.preflight.blockingErrors).toMatchObject([{code:'SURVEY_LINKED_IDENTITY_REQUIRED'}])
    const path='/studies/'+result.data.studyId
    const report=await post(path+'/validate',{},randomUUID(),headers)
    const activation=await post(path+'/activate',{expectedManifestHash:report.data.manifestHash,approvalRecordRef:'test',participantContactRef:'test'},randomUUID(),headers)
    expect(activation.error).toMatchObject({code:'PUBLICATION_NOT_READY',fieldErrors:[{code:'SURVEY_LINKED_IDENTITY_REQUIRED'}]})
  })
  it('serializes parallel duplicate commands and checks authority again before replay',async() => {
    const key = randomUUID(), count = await db.teacherStudy.count({where:{projectId}})
    const [one,two] = await Promise.all([post('/studies',draft,key),post('/studies',draft,key.toUpperCase())])
    expect([one.status,two.status]).toEqual([201,201])
    expect(one.data).toEqual(two.data)
    expect(await db.teacherStudy.count({where:{projectId}})).toBe(count+1)
    expect((await post('/studies',{...draft,retentionDays:5},key)).error.code).toBe('IDEMPOTENCY_CONFLICT')
    await db.teacherProjectScope.update({where:{projectId},data:{revokedAt:new Date()}})
    try { expect((await post('/studies',draft,key)).status).toBe(403) }
    finally { await db.teacherProjectScope.update({where:{projectId},data:{revokedAt:null}}) }
  })
  it('binds consent to the current Survey participant and excludes researcher-only, revoked and cross-project credentials',async() => {
    const {studyId,path}=await activeTeacherStudy()
    const {person,headers,researchCode}=await issuedParticipant()
    const input={consentAccepted:true,consentVersion:'1.0.0',eligibilityDeclarations:{adult:true,teachingStatus:'NEW_TEACHER'}}
    expect((await post(path+'/enroll',input)).status).toBe(403)
    expect((await post(path+'/enroll',input,randomUUID(),headers)).error.code).toBe('INELIGIBLE')
    await db.teacherParticipantEligibility.create({data:{id:randomUUID(),participantId:person.id,projectId,evidenceRef:'synthetic-declaration',
      adultStatus:'ADULT',synthetic:true,teachingStatus:'NEW_TEACHER',readsChinese:true,ordinaryK12:true,currentlyTeaching:true,taughtInLastYear:true,
      teachingMonths:6,verifiedAt:new Date()}})
    expect((await post(path+'/enroll',{...input,consentAccepted:false},randomUUID(),headers)).error.code).toBe('CONSENT_REQUIRED')
    expect((await post(path+'/enroll',{...input,synthetic:true},randomUUID(),headers)).status).toBe(422)
    const otherProject=await db.surveyProject.create({data:{id:randomUUID(),ownerUserId:ownerId,title:'Other synthetic project',collectionMode:'LINKED_WAVES'}})
    const otherSecret=randomBytes(32).toString('base64url')
    await db.surveyParticipant.create({data:{id:randomUUID(),projectId:otherProject.id,researchCode,credentialHash:hashResearchCredential(otherSecret)}})
    expect((await post(path+'/enroll',input,randomUUID(),{...headers,Authorization:'Bearer '+otherSecret})).status).toBe(403)
    vi.stubEnv('SURVEY_PUBLICATION_ENABLED','false')
    try {
      expect((await post(path+'/enroll',input,randomUUID(),headers)).status).toBe(404)
      expect(await db.teacherEnrollment.count({where:{studyId}})).toBe(0)
    } finally { vi.stubEnv('SURVEY_PUBLICATION_ENABLED','true') }
    const key=randomUUID()
    const [a,b,c]=await Promise.all([post(path+'/enroll',input,key,headers),post(path+'/enroll',input,key.toUpperCase(),headers),post(path+'/enroll',input,randomUUID(),headers)])
    expect([a.status,b.status,c.status]).toEqual([201,201,201])
    expect(a.data).toEqual(b.data)
    expect(a.data).toEqual(c.data)
    expect(a.data).toEqual({enrollmentId:expect.any(String),adultEvidence:'VERIFIED',allowedWaves:['SINGLE']})
    expect(await db.teacherEnrollment.count({where:{studyId}})).toBe(1)
    const row=await db.teacherEnrollment.findUniqueOrThrow({where:{id:a.data.enrollmentId}})
    expect(row.participantPseudonym).not.toBe(person.id)
    expect(row.existingIdentityRef).toBe(person.id)
    await db.surveyParticipant.update({where:{id:person.id},data:{credentialRevokedAt:new Date()}})
    expect((await post(path+'/enroll',input,key,headers)).status).toBe(403)
  })
  it('takes the Survey project lock before the participant lock on the first withdrawal',async() => {
    const study=await activeTeacherStudy()
    const {person,headers}=await issuedParticipant()
    await db.teacherParticipantEligibility.create({data:{id:randomUUID(),participantId:person.id,projectId,evidenceRef:'lock-order-fixture',
      synthetic:true,adultStatus:'ADULT',teachingStatus:'APPLICANT',readsChinese:true,ordinaryK12:true,currentlyTeaching:false,taughtInLastYear:false,verifiedAt:new Date()}})
    const first=await post(study.path+'/enroll',{consentAccepted:true,consentVersion:'1.0.0',eligibilityDeclarations:{adult:true,teachingStatus:'APPLICANT'}},randomUUID(),headers)
    expect(first.status).toBe(201)
    expect(await db.teacherWithdrawalKey.findUnique({where:{projectId}})).toBeNull()
    let pending:ReturnType<typeof post>|undefined
    try {
      await db.$transaction(async tx => {
        const [owner]=await tx.$queryRaw<{pid:number}[]>`SELECT pg_backend_pid() AS pid FROM survey_projects WHERE id=${projectId} FOR UPDATE`
        pending=post('/enrollments/'+first.data.enrollmentId+'/withdraw',{scope:'STOP_FUTURE',expectedRevision:1},randomUUID(),headers)
        let waiting=false
        for (let n=0;n<100 && !waiting;n++) {
          const [observed]=await tx.$queryRaw<{waiting:boolean}[]>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity a WHERE ${owner.pid}::int=ANY(pg_blocking_pids(a.pid))) AS waiting`
          waiting=observed.waiting
          if (!waiting) await new Promise(resolve=>setTimeout(resolve,10))
        }
        expect(waiting).toBe(true)
        await tx.$queryRaw`SELECT id FROM survey_participants WHERE id=${person.id} FOR UPDATE NOWAIT`
      })
    } finally { if (pending) expect((await pending).status).toBe(202) }
  })
  it('stops future participation and deletes only the requested study, including retries after erasure',async() => {
    const a=await activeTeacherStudy(), b=await activeTeacherStudy()
    const {person,headers}=await issuedParticipant()
    const other=await issuedParticipant()
    const profile=await db.teacherParticipantEligibility.create({data:{id:randomUUID(),participantId:person.id,projectId,evidenceRef:'shared synthetic eligibility',
      adultStatus:'ADULT',synthetic:true,teachingStatus:'NEW_TEACHER',readsChinese:true,ordinaryK12:true,currentlyTeaching:true,taughtInLastYear:true,teachingMonths:8,verifiedAt:new Date()}})
    const consent={consentAccepted:true,consentVersion:'1.0.0',eligibilityDeclarations:{adult:true,teachingStatus:'NEW_TEACHER'}}
    const enrollKey=randomUUID(), enrolled=await post(a.path+'/enroll',consent,enrollKey,headers)
    expect(enrolled.status).toBe(201)
    const id=enrolled.data.enrollmentId, path='/enrollments/'+id+'/withdraw'
    const stop={scope:'STOP_FUTURE',expectedRevision:1,reason:'private synthetic reason'}
    expect((await post(path,stop)).status).toBe(403)
    expect((await post(path,stop,randomUUID(),other.headers)).status).toBe(403)
    expect((await post(path,stop,enrollKey,headers)).error.code).toBe('IDEMPOTENCY_CONFLICT')
    expect((await post(path,stop,randomUUID(),{...headers,'If-Match':'2'})).error.code).toBe('REVISION_CONFLICT')
    const stopKey=randomUUID()
    const [one,two]=await Promise.all([post(path,stop,stopKey,headers),post(path,stop,stopKey.toUpperCase(),headers)])
    expect(one).toMatchObject({status:202,revision:2,data:{state:'STOPPED',scope:'STOP_FUTURE'}})
    expect(two.data).toEqual(one.data)
    expect((await post(path,{...stop,reason:'changed'},stopKey,headers)).error.code).toBe('IDEMPOTENCY_CONFLICT')
    expect((await post(a.path+'/enroll',consent,enrollKey,headers)).error.code).toBe('WITHDRAWN')
    expect((await db.teacherEnrollment.findUniqueOrThrow({where:{id}})).existingIdentityRef).toBe(person.id)
    const erase={scope:'DELETE_IDENTIFIABLE',expectedRevision:2,reason:'private synthetic erase reason'}
    const priorSurveyAttempts=await db.surveyWaveAttempt.count({where:{participantId:person.id}})
    // Use the raw enrollment UUID itself as the caller's key. Erasure must not retain it.
    vi.stubEnv('SURVEY_PUBLICATION_ENABLED','false')
    await db.teacherStudy.update({where:{id:a.studyId},data:{status:'CLOSED',studyEnabled:false}})
    await db.surveyParticipant.update({where:{id:person.id},data:{status:'REVOKED',credentialRevokedAt:new Date()}})
    try {
      const [deleted,retry]=await Promise.all([post(path,erase,id,headers),post(path,erase,id,headers)])
      expect(deleted).toMatchObject({status:202,revision:3,data:{state:'DELETED',scope:'DELETE_IDENTIFIABLE'}})
      expect(retry.data).toEqual(deleted.data)
      expect((await post(path,erase,id,other.headers)).status).toBe(403)
      expect((await post(path,{...erase,reason:'different'},id,headers)).error.code).toBe('IDEMPOTENCY_CONFLICT')
      expect((await post(path,{scope:'STOP_FUTURE',expectedRevision:3},randomUUID(),headers)).error.code).toBe('STATE_CONFLICT')
      expect((await post(path,stop,stopKey,headers)).data).toEqual(one.data)
    } finally { vi.stubEnv('SURVEY_PUBLICATION_ENABLED','true') }
    expect(await db.teacherEnrollment.findUnique({where:{id}})).toBeNull()
    const receipts=await db.teacherWithdrawalReceipt.findMany({where:{studyId:a.studyId}})
    const commands=await db.teacherStudyCommand.findMany({where:{studyId:a.studyId,actorId:{not:ownerId}}})
    expect(receipts).toHaveLength(2)
    expect(commands).toHaveLength(2)
    const surviving=JSON.stringify({receipts,commands})
    for (const secret of [id,person.id,person.researchCode,stop.reason,erase.reason,stopKey]) expect(surviving).not.toContain(secret)
    expect(await db.surveyWaveAttempt.count({where:{participantId:person.id}})).toBe(priorSurveyAttempts)
    expect(await db.teacherParticipantEligibility.findUnique({where:{id:profile.id}})).toBeTruthy()
    await db.surveyParticipant.update({where:{id:person.id},data:{status:'ACTIVE',credentialRevokedAt:null}})
    await db.teacherStudy.update({where:{id:a.studyId},data:{status:'ACTIVE',studyEnabled:true}})
    expect((await post(a.path+'/enroll',consent,randomUUID(),headers)).error.code).toBe('WITHDRAWN')
    expect((await post(b.path+'/enroll',consent,id,headers)).error.code).toBe('IDEMPOTENCY_CONFLICT')
    const sibling=await post(b.path+'/enroll',consent,randomUUID(),headers)
    expect(sibling.status).toBe(201)
    const fresh='/enrollments/'+sibling.data.enrollmentId+'/withdraw'
    const direct=await post(fresh,{scope:'DELETE_IDENTIFIABLE',expectedRevision:1},randomUUID(),headers)
    expect(direct).toMatchObject({status:202,revision:2,data:{state:'DELETED'}})
  })
  it('serializes deletion against an enrollment retry for the same Survey identity',async() => {
    const {studyId,path}=await activeTeacherStudy()
    const {person,headers}=await issuedParticipant()
    await db.teacherParticipantEligibility.create({data:{id:randomUUID(),participantId:person.id,projectId,evidenceRef:'synthetic-race',
      synthetic:true,adultStatus:'ADULT',teachingStatus:'PRE_SERVICE',readsChinese:true,ordinaryK12:true,currentlyTeaching:false,
      taughtInLastYear:false,verifiedAt:new Date()}})
    const body={consentAccepted:true,consentVersion:'1.0.0',eligibilityDeclarations:{adult:true,teachingStatus:'PRE_SERVICE'}}
    const first=await post(path+'/enroll',body,randomUUID(),headers)
    expect(first.status).toBe(201)
    const [removed,raced]=await Promise.all([
      post('/enrollments/'+first.data.enrollmentId+'/withdraw',{scope:'DELETE_IDENTIFIABLE',expectedRevision:1},randomUUID(),headers),
      post(path+'/enroll',body,randomUUID(),headers),
    ])
    expect(removed.status).toBe(202)
    expect(Object.keys(removed.data).sort()).toEqual(['receivedAt','scope','state','withdrawalReceiptId'])
    expect(new Date(removed.data.receivedAt).toISOString()).toBe(removed.data.receivedAt)
    expect([201,403]).toContain(raced.status)
    if (raced.status===201) expect(raced.data.enrollmentId).toBe(first.data.enrollmentId)
    expect(await db.teacherEnrollment.count({where:{studyId}})).toBe(0)
    expect(await db.teacherWithdrawalReceipt.count({where:{studyId}})).toBe(1)
    expect((await post(path+'/enroll',body,randomUUID(),headers)).error.code).toBe('WITHDRAWN')
  })
  it('allocates once in each frozen C cohort and retains counts after erasing a participant',async() => {
    const cohorts = [schedule,{...schedule,cohortCode:'west'}]
    const cDraft = cohortDraft
    const unconfigured = await post('/studies',cDraft)
    expect(unconfigured.data.preflight.blockingErrors.map((e:{code:string}) => e.code)).toContain('COHORT_PLAN_REQUIRED')
    await db.teacherProjectScope.update({where:{projectId},data:{cohortPlan:cohorts}})
    const {path,studyId} = await activeTeacherStudy(cDraft)
    const current = await db.teacherManifest.findUniqueOrThrow({where:{studyId}})
    expect(current.publicationTerms).toMatchObject({wavePlan:{cohortPlan:cohorts}})
    await db.teacherProjectScope.update({where:{projectId},data:{cohortPlan:[{...schedule,cohortCode:'changed'}]}})
    const people:Awaited<ReturnType<typeof issuedParticipant>>[]=[]
    for (const cohortCode of [null,'east','east','east','east','west']) {
      const actor=await issuedParticipant()
      people.push(actor)
      await db.teacherParticipantEligibility.create({data:{id:randomUUID(),projectId,participantId:actor.person.id,cohortCode,
        evidenceRef:'synthetic-roster',synthetic:true,adultStatus:'ADULT',teachingStatus:'IN_SERVICE',
        readsChinese:true,ordinaryK12:true,currentlyTeaching:true,taughtInLastYear:true,verifiedAt:new Date()}})
    }
    const body={consentAccepted:true,consentVersion:'1.0.0',eligibilityDeclarations:{adult:true,teachingStatus:'IN_SERVICE'}}
    const enroll=(index:number,key=randomUUID()) => post(path+'/enroll',body,key,people[index].headers)
    expect((await enroll(0)).error.code).toBe('COHORT_REQUIRED')
    expect(await db.teacherEnrollment.count({where:{studyId}})).toBe(0)
    const orphan={studyId,cohortCode:'changed'}
    await db.teacherAllocationCohort.create({data:orphan})
    await db.teacherParticipantEligibility.update({where:{participantId_projectId:{projectId,participantId:people[0].person.id}},data:{cohortCode:'changed'}})
    expect((await enroll(0)).error.code).toBe('COHORT_REQUIRED')
    expect(await db.teacherEnrollment.count({where:{studyId}})).toBe(0)
    await db.teacherAllocationCohort.delete({where:{studyId_cohortCode:orphan}})
    const key=randomUUID()
    const accepted=await Promise.all([enroll(1,key),enroll(2),enroll(3),enroll(4),enroll(5),enroll(1,key)])
    expect(accepted.map(r=>r.status)).toEqual([201,201,201,201,201,201])
    expect(accepted[0].data).toEqual(accepted[5].data)
    expect(accepted[0].data).toEqual({enrollmentId:expect.any(String),adultEvidence:'VERIFIED',allowedWaves:['T0','T1','T2','T3']})
    const id=accepted[0].data.enrollmentId
    const counters=() => db.teacherAllocationCohort.findMany({where:{studyId},orderBy:{cohortCode:'asc'},select:{groupCounts:true}})
    const totals=await counters()
    expect(totals[0].groupCounts).toEqual([1,1,1,1])
    expect([...totals[1].groupCounts].sort()).toEqual([0,0,0,1])
    const allocations=await db.teacherFormAssignment.findMany({where:{studyId}})
    expect(allocations).toHaveLength(5)
    expect(new Set(allocations.map(a=>a.seedDigest)).size).toBe(5)
    for (const a of allocations) {
      const forms=['A','B','C','D']
      const row=[...forms.slice(a.groupIndex),...forms.slice(0,a.groupIndex)]
      expect(a.formsByWave).toEqual({T0:row[0],T1:row[1],T2:row[2],T3:row[3]})
      expect(a.learningCondition).toEqual({order:['C-L02','C-L01'],SELF:'C-L02',ASSIGNED:'C-L01'})
      expect(a.allocationVersion).toBe('1.0.0')
    }
    await expect(db.teacherFormAssignment.update({where:{enrollmentId:id},data:{groupIndex:0}})).rejects.toThrow()
    await db.teacherParticipantEligibility.update({where:{participantId_projectId:{projectId,participantId:people[1].person.id}},data:{cohortCode:'west'}})
    expect((await enroll(1)).data).toEqual(accepted[0].data)
    expect(await db.teacherFormAssignment.findUnique({where:{enrollmentId:id}})).toMatchObject({cohortCode:'east'})
    const withdraw='/enrollments/'+id+'/withdraw'
    expect((await post(withdraw,{scope:'STOP_FUTURE',expectedRevision:1},randomUUID(),people[1].headers)).status).toBe(202)
    expect(await counters()).toEqual(totals)
    expect(await db.teacherFormAssignment.findUnique({where:{enrollmentId:id}})).toBeTruthy()
    expect((await post(withdraw,{scope:'DELETE_IDENTIFIABLE',expectedRevision:2},randomUUID(),people[1].headers)).status).toBe(202)
    expect(await db.teacherFormAssignment.findUnique({where:{enrollmentId:id}})).toBeNull()
    expect((await enroll(1)).error.code).toBe('WITHDRAWN')
    await db.teacherFormAssignment.delete({where:{enrollmentId:accepted[1].data.enrollmentId}})
    expect((await enroll(2)).error.code).toBe('ALLOCATION_UNAVAILABLE')
    expect(await counters()).toEqual(totals)
  })
  it('starts once, restores the original A order and gives the coordinator metadata-only status',async()=>{
    const {studyId,path}=await activeTeacherStudy()
    const [one,two]=await Promise.all([enrollVisit(path),enrollVisit(path)])
    const start='/enrollments/'+one.id+'/attempts', input={wave:'SINGLE',resume:true}, key=randomUUID()
    expect((await post(start,input)).status).toBe(403)
    expect((await post(start,input,randomUUID(),two.headers)).status).toBe(403)
    expect((await post(start,{...input,wave:'T1'},randomUUID(),one.headers)).error.code).toBe('INVALID_WAVE')
    const starts=await Promise.all([post(start,input,key,one.headers),post(start,input,key,one.headers),post(start,input,randomUUID(),one.headers)])
    expect(starts.map(r=>r.status)).toEqual([200,200,200])
    expect(starts[1].data).toEqual(starts[0].data)
    expect(starts[2].data).toEqual(starts[0].data)
    const first=starts[0].data
    expect(first).toMatchObject({wave:'SINGLE',attemptEpoch:1,formId:null,revision:1})
    expect(first.manifest.moduleBindings.every((b:{itemIds:string[]})=>b.itemIds.length===0)).toBe(true)
    expect(first.modules.map((m:{state:string})=>m.state)).toEqual(['NOT_REACHED','HUMAN_PENDING'])
    expect(first.modules.every((m:{nativeAttemptId:unknown;launchContextToken:unknown})=>m.nativeAttemptId===null&&m.launchContextToken===null)).toBe(true)
    expect((await statusOf(first.attemptId,one.headers)).data.modules).toEqual(first.modules)
    expect((await statusOf(first.attemptId,{Cookie:cookie})).data).toEqual({attemptId:first.attemptId,state:'CREATED',revision:1,modules:[],reportState:'NOT_READY'})
    expect((await statusOf(first.attemptId,two.headers)).status).toBe(403)
    vi.stubEnv('SURVEY_PUBLICATION_ENABLED','false')
    try {
      expect((await statusOf(first.attemptId,one.headers)).status).toBe(404)
      expect((await statusOf(first.attemptId,{Cookie:cookie})).data.modules).toEqual([])
    } finally { vi.stubEnv('SURVEY_PUBLICATION_ENABLED','true') }
    const secondPath='/enrollments/'+two.id+'/attempts'
    await db.teacherStudy.update({where:{id:studyId},data:{status:'CLOSED'}})
    expect((await post(start,input,key,one.headers)).data).toEqual(first)
    await db.teacherAttempt.update({where:{id:first.attemptId},data:{state:'PAUSED',revision:{increment:1}}})
    expect((await post(start,input,key,one.headers)).data).toEqual(first)
    expect((await post(start,input,randomUUID(),one.headers)).data).toMatchObject({attemptId:first.attemptId,revision:3})
    expect((await statusOf(first.attemptId,one.headers)).data.state).toBe('IN_PROGRESS')
    expect((await post(secondPath,input,randomUUID(),two.headers)).error.code).toBe('STUDY_CLOSED')
    await db.teacherStudy.update({where:{id:studyId},data:{status:'ACTIVE'}})
    expect((await post(secondPath,input,randomUUID(),two.headers)).status).toBe(200)
    const rows=await db.teacherAttempt.findMany({where:{studyId},select:{orderCondition:true}})
    expect(rows.map(r=>r.orderCondition).sort()).toEqual(['A-ORDER1','A-ORDER2'])
    expect(await db.teacherStartCounter.findUnique({where:{studyId}})).toMatchObject({starts:2})
    expect((await post('/enrollments/'+one.id+'/withdraw',{scope:'STOP_FUTURE',expectedRevision:1},randomUUID(),one.headers)).status).toBe(202)
    expect((await post(start,input,key,one.headers)).error.code).toBe('WITHDRAWN')
    expect((await statusOf(first.attemptId,{Cookie:cookie})).status).toBe(403)
    expect((await post('/enrollments/'+one.id+'/withdraw',{scope:'DELETE_IDENTIFIABLE',expectedRevision:2},randomUUID(),one.headers)).status).toBe(202)
    expect(await db.teacherAttempt.findUnique({where:{id:first.attemptId}})).toBeNull()
    expect(await db.teacherStartCounter.findUnique({where:{studyId}})).toMatchObject({starts:2})
  })
  it('seals an explicitly incomplete unstarted visit once and removes its report input on erasure', async () => {
    const { path } = await activeTeacherStudy(), actor = await enrollVisit(path), other = await enrollVisit(path)
    const opened = await post('/enrollments/' + actor.id + '/attempts', { wave: 'SINGLE', resume: true }, randomUUID(), actor.headers)
    const {attemptId} = opened.data, final = '/attempts/' + attemptId + '/finalize', key = randomUUID()
    const input = { receiptRefs: [], finalizeIncomplete: true, expectedRevision: opened.revision }
    expect((await post(final, input)).status).toBe(403)
    expect((await post(final, input, key, other.headers)).status).toBe(403)
    expect((await post(final, input, key, {...actor.headers,'X-CSRF-Token':'incorrect'})).status).toBe(403)
    expect((await post(final, input, key, {...actor.headers,'If-Match':'9999'})).error.code).toBe('REVISION_CONFLICT')
    expect((await post(final, {...input, expectedRevision: opened.revision + 1}, key, actor.headers)).error.code).toBe('REVISION_CONFLICT')
    expect((await post(final, {...input, finalizeIncomplete:false}, key, actor.headers)).error.code).toBe('MODULES_PENDING')
    expect(await db.teacherReportJob.count({where:{teacherAttemptId:attemptId}})).toBe(0)
    const [one,two] = await Promise.all([post(final,input,key,actor.headers),post(final,input,key,actor.headers)])
    expect(one.status).toBe(202)
    expect(two.data).toEqual(one.data)
    expect(one.revision).toBe(opened.revision+1)
    const job = await db.teacherReportJob.findUniqueOrThrow({where:{teacherAttemptId:attemptId}})
    expect(job.id).toBe(one.data.reportJobId)
    expect(job.snapshot).toMatchObject({attemptId,incomplete:true,modules:expect.arrayContaining([
      expect.objectContaining({kind:'PARTICIPANT_RUNTIME',state:'NOT_REACHED',receipt:null,nativeAttemptId:null}),
      expect.objectContaining({kind:'HUMAN_EVIDENCE',state:'HUMAN_PENDING',receipt:null,nativeAttemptId:null})])})
    expect(await db.situationalAttempt.count({where:{teacherAttemptId:attemptId}})).toBe(0)
    await expect(db.teacherReportJob.update({where:{id:job.id},data:{snapshot:{}}})).rejects.toThrow()
    await expect(db.teacherAttempt.update({where:{id:attemptId},data:{state:'IN_PROGRESS',submittedAt:null}})).rejects.toThrow()
    expect((await post(final,{...input,finalizeIncomplete:false},key,actor.headers)).error.code).toBe('IDEMPOTENCY_CONFLICT')
    expect((await post(final,input,randomUUID(),actor.headers)).data).toEqual(one.data)
    expect((await statusOf(attemptId,actor.headers)).data).toMatchObject({state:'SUBMITTED',reportState:'PENDING'})
    await post('/enrollments/'+actor.id+'/withdraw',{scope:'STOP_FUTURE',expectedRevision:1},randomUUID(),actor.headers)
    expect((await post(final,input,key,actor.headers)).error.code).toBe('WITHDRAWN')
    await post('/enrollments/'+actor.id+'/withdraw',{scope:'DELETE_IDENTIFIABLE',expectedRevision:2},randomUUID(),actor.headers)
    expect(await db.teacherReportJob.findUnique({where:{id:job.id}})).toBeNull()
    expect((await fetch(origin+'/attempts/'+attemptId+'/receipts',{headers:actor.headers})).status).toBe(403)
  })

  it('keeps real enrollment and attempts closed even for a previously published study with valid adult credentials',async()=>{
    const actor=await issuedParticipant()
    await db.teacherParticipantEligibility.create({data:{id:randomUUID(),projectId,participantId:actor.person.id,evidenceRef:'synthetic test of verified eligibility',
      synthetic:false,adultStatus:'ADULT',teachingStatus:'NEW_TEACHER',teachingMonths:2,readsChinese:true,ordinaryK12:true,
      currentlyTeaching:true,taughtInLastYear:true,verifiedAt:new Date(),validUntil:new Date(Date.now()+3600000)}})
    for (const mode of ['RESEARCH','DEVELOPMENT'] as const) {
      const projectDraft={...draft,mode}
      const created=await post('/studies',projectDraft), studyId=created.data.studyId
      const path='/studies/'+studyId, preview=(await post(path+'/validate',{})).data
      expect(preview.blockingErrors.map((i:{code:string})=>i.code)).toContain('PARTICIPANT_RUNTIME_PENDING')
      expect((await post(path+'/activate',{expectedManifestHash:preview.manifestHash,approvalRecordRef:'verified',participantContactRef:'approved'})).error.code).toBe('PUBLICATION_NOT_READY')
      const identity=preview.frozenManifestPreview
      await db.teacherManifest.create({data:{id:identity.manifestId,studyId,manifestHash:preview.manifestHash,
        payload:identity,publicationTerms:{draft:projectDraft,allowsDeclaredAdult:false},createdBy:ownerId}})
      await db.teacherStudy.update({where:{id:studyId},data:{status:'ACTIVE',studyEnabled:true,revision:2,
        approvalRecordRef:'verified',participantContactRef:'approved',capabilitySnapshotHash:digest}})
      const consent={consentAccepted:true,consentVersion:'1.0.0',eligibilityDeclarations:{adult:true,teachingStatus:'NEW_TEACHER'}}
      expect((await post(path+'/enroll',consent,randomUUID(),actor.headers)).error.code).toBe('PARTICIPANT_RUNTIME_PENDING')
      const prior=await db.teacherEnrollment.create({data:{id:randomUUID(),studyId,projectId,existingIdentityRef:actor.person.id,
        participantPseudonym:randomUUID(),adultEvidence:'VERIFIED',teachingStatus:'NEW_TEACHER',synthetic:false,eligibilityDigest:digest,consentAt:new Date(),consentVersion:'1.0.0'}})
      expect((await post('/enrollments/'+prior.id+'/attempts',{wave:'SINGLE',resume:true},randomUUID(),actor.headers)).error.code).toBe('PARTICIPANT_RUNTIME_PENDING')
      expect(await db.teacherAttempt.count({where:{enrollmentId:prior.id}})).toBe(0)
      expect((await post('/enrollments/'+prior.id+'/withdraw',{scope:'DELETE_IDENTIFIABLE',expectedRevision:1},randomUUID(),actor.headers)).status).toBe(202)
    }
  })
  it('launches only the assigned C form, requires early approval and closes expired resumes',async()=>{
    const hour=3_600_000, now=Date.now(), at=(hours:number)=>new Date(now+hours*hour).toISOString()
    const planned={...schedule,plannedStart:at(96),plannedEnd:at(120)}
    const finished={...schedule,cohortCode:'finished',plannedStart:at(-200),plannedEnd:at(-100),actualStart:at(-200),actualEnd:at(-100)}
    await db.teacherProjectScope.update({where:{projectId},data:{cohortPlan:[planned,finished]}})
    const {studyId,path}=await activeTeacherStudy(cohortDraft)
    const first=await enrollVisit(path,'east'), past=await enrollVisit(path,'finished')
    const start='/enrollments/'+first.id+'/attempts', early={wave:'T0',resume:true}
    expect((await post(start,early,randomUUID(),first.headers)).error.code).toBe('WAVE_NOT_OPEN')
    expect((await post(start,{...early,reason:'client'},randomUUID(),first.headers)).status).toBe(422)
    expect((await post(start,{...early,wave:'T1'},randomUUID(),first.headers)).error.code).toBe('WAVE_ANCHOR_PENDING')
    expect(await db.teacherAttempt.count({where:{studyId}})).toBe(0)
    await db.teacherEarlyWaveApproval.create({data:{enrollmentId:first.id,wave:'T0',ownerId,reason:'Synthetic early visit',
      approvedAt:new Date(now-hour),validUntil:new Date(now+hour)}})
    const ok=await post(start,early,randomUUID(),first.headers)
    expect(ok.status).toBe(200)
    expect(ok.data.modules.map((m:{moduleId:string})=>m.moduleId)).toEqual(['C-FORM-'+ok.data.formId,'C-RESOURCES'])
    expect(JSON.stringify(ok.data.manifest)).not.toContain('C-REVISION')
    expect(JSON.stringify(ok.data)).not.toContain('Synthetic early visit')
    expect(JSON.stringify(ok.data)).not.toContain('private-item')
    expect(await db.teacherAttempt.findUnique({where:{id:ok.data.attemptId}})).toMatchObject({windowSnapshot:{stateAtStart:'EARLY',source:'PLANNED',earlyReason:'Synthetic early visit'}})
    const [time]=await db.$queryRaw<{stored:string;at:string}[]>`SELECT to_char(started_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS stored,
      window_snapshot->>'startedAt' AS at FROM teacher_attempts WHERE id=${ok.data.attemptId}::uuid`
    expect(time.at).toMatch(/\.\d{6}Z$/)
    expect(time.stored).toBe(time.at)
    const later='/enrollments/'+past.id+'/attempts', follow={wave:'T2',resume:true}
    const response=await post(later,follow,randomUUID(),past.headers)
    expect(response.status).toBe(200)
    expect(response.data.modules.map((m:{moduleId:string})=>m.moduleId)).toEqual(['C-FORM-'+response.data.formId,'C-RESOURCES','C-PRACTICE'])
    const id=response.data.attemptId
    expect(await db.teacherAttempt.findUnique({where:{id}})).toMatchObject({windowSnapshot:{stateAtStart:'LATE',source:'ACTUAL'}})
    await expect(db.teacherAttempt.update({where:{id},data:{formId:'invalid'}})).rejects.toThrow()
    await db.teacherStudy.update({where:{id:studyId},data:{status:'CLOSED'}})
    expect((await post(later,follow,randomUUID(),past.headers)).error.code).toBe('RESUME_WINDOW_CLOSED')
  })
  it('confirms one practice page at a time and persists navigation without starting a native attempt',async()=>{
    const {path,studyId}=await activeTeacherStudy()
    const owner=await enrollVisit(path), other=await enrollVisit(path)
    const started=await post('/enrollments/'+owner.id+'/attempts',{wave:'SINGLE',resume:true},randomUUID(),owner.headers)
    const id=started.data.attemptId, base='/attempts/'+id, slot=base+'/modules/test-core'
    const get=async(part:string,headers=owner.headers)=>{
      const response=await fetch(origin+part,{headers})
      return {status:response.status,...await response.json()}
    }
    expect((await get(slot+'/delivery',other.headers)).status).toBe(403)
    expect((await fetch(origin+slot+'/delivery',{headers:{Cookie:cookie}})).status).toBe(403)
    expect((await get(base+'/modules/test-human/delivery')).status).toBe(403)
    const opening=await get(slot+'/delivery')
    expect(opening.status).toBe(200)
    const prompt=opening.data.items[0]
    expect(prompt).toMatchObject({type:'PRACTICE_CHOICE',currentStage:'local0',unlockedTeachingText:''})
    expect(prompt.options[0]).toEqual({optionId:'a',text:'a'})
    expect(JSON.stringify(opening)).not.toContain('fixed')
    const navigation={revision:1,currentModuleId:'test-core',currentNodeKey:prompt.itemId,nativeDraftRevision:0}
    const checkpoint=(payload:unknown,key=randomUUID(),headers=owner.headers)=>post(base+'/checkpoint',payload,key,headers,'PATCH')
    expect((await checkpoint({...navigation,nativeDraftRevision:1})).error.code).toBe('NATIVE_DRAFT_CONFLICT')
    expect((await checkpoint({...navigation,currentNodeKey:'future'})).error.code).toBe('STAGE_LOCKED')
    const checkKey=randomUUID()
    const saved=await checkpoint(navigation,checkKey)
    expect(saved).toMatchObject({status:200,revision:2,data:{revision:2,savedAt:expect.any(String)}})
    expect((await checkpoint(navigation,checkKey)).data).toEqual(saved.data)
    expect((await get(slot+'/delivery')).data.items).toEqual(opening.data.items)
    const approve=(pageId:string,revision:number,key=randomUUID())=>post(slot+'/practice',{action:'CONFIRM_PAGE',pageId,revision},key,owner.headers)
    expect((await approve(prompt.itemId,1)).error.code).toBe('REVISION_CONFLICT')
    expect((await approve(prompt.itemId,2,checkKey)).error.code).toBe('IDEMPOTENCY_CONFLICT')
    const key=randomUUID()
    const [a,b]=await Promise.all([approve(prompt.itemId,2,key),approve(prompt.itemId,2,key)])
    expect(a.data).toEqual(b.data)
    expect(a.revision).toBe(3)
    expect((await get(slot+'/delivery')).data.items[0]).toMatchObject({type:'PRACTICE_CONFIDENCE',confidenceOptions:[25,50,75,95]})
    expect((await approve(prompt.itemId,3)).error.code).toBe('STAGE_LOCKED')
    let detail=await get(slot+'/delivery')
    const seen:string[]=[]
    for (let n=0;n<8 && detail.data.items[0].type!=='MODULE_INSTRUCTION';n++) {
      const item=detail.data.items[0]
      seen.push(item.currentStage+'/'+item.type)
      expect((await approve(item.itemId,detail.revision)).status).toBe(200)
      detail=await get(slot+'/delivery')
    }
    expect(seen).toEqual(['local0/PRACTICE_CONFIDENCE','local0/PRACTICE_FEEDBACK','local1/PRACTICE_CHOICE','local1/PRACTICE_FEEDBACK'])
    expect(detail.data.items[0]).toMatchObject({type:'MODULE_INSTRUCTION',itemId:'test-core-ENTRY'})
    expect((await approve('test-core-ENTRY',detail.revision)).error.code).toBe('STAGE_LOCKED')
    const repeat=await post(slot+'/practice',{action:'REPEAT_PRACTICE',pageId:'test-core-ENTRY',revision:detail.revision},randomUUID(),owner.headers)
    expect(repeat.status).toBe(200)
    expect((await get(slot+'/delivery')).data.items).toEqual(opening.data.items)
    const row=await db.teacherAttempt.findUniqueOrThrow({where:{id}})
    expect(row.state).toBe('CREATED')
    expect(row.navigation).toBeNull()
    expect(row.practiceState).toMatchObject({confirmed:[],completed:[]})
    await post('/enrollments/'+owner.id+'/withdraw',{scope:'STOP_FUTURE',expectedRevision:1},randomUUID(),owner.headers)
    expect((await approve(prompt.itemId,2,key)).error.code).toBe('WITHDRAWN')
    expect((await get(slot+'/delivery')).error.code).toBe('WITHDRAWN')
    await post('/enrollments/'+owner.id+'/withdraw',{scope:'DELETE_IDENTIFIABLE',expectedRevision:2},randomUUID(),owner.headers)
    expect(await db.teacherAttempt.count({where:{id}})).toBe(0)
    expect(await db.teacherStudyCommand.count({where:{studyId,actorId:'survey-participant:'+owner.person.id}})).toBe(0)
  })
  it.skipIf(!process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT)('serves the pinned A/B/C practice via real Survey credentials without disclosing other modules',async()=>{
    const root=process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT!
    try {
      for (const scenario of ['A','B','C'] as const) {
        release={publication:loadPublicationCatalog(root,scenario),delivery:loadPracticeCatalog(root,scenario)}
        if (scenario==='C') {
          const now=Date.now(), end=new Date(now-20*86400000).toISOString(), start=new Date(now-21*86400000).toISOString()
          await db.teacherProjectScope.update({where:{projectId},data:{cohortPlan:[{...schedule,actualStart:start,actualEnd:end}]}})
        }
        const {path}=await activeTeacherStudy({...draft,scenario,selectedModules:[...release.publication.required]})
        const actor=await enrollVisit(path,scenario==='C'?'east':null)
        const started=await post('/enrollments/'+actor.id+'/attempts',{wave:scenario==='C'?'T1':'SINGLE',resume:true},randomUUID(),actor.headers)
        expect(started.status).toBe(200)
        const url=origin+'/attempts/'+started.data.attemptId+'/modules/'
        const [first,second]=started.data.modules
        const response=await fetch(url+first.moduleId+'/delivery',{headers:actor.headers})
        const data=await response.json()
        expect(response.status).toBe(200)
        expect(data.data.items).toHaveLength(1)
        expect(data.data.items[0]).toMatchObject({type:'PRACTICE_CHOICE',moduleId:first.moduleId,unlockedTeachingText:''})
        expect((await fetch(url+second.moduleId+'/delivery',{headers:actor.headers})).status).toBe(409)
        if (scenario==='C') {
          const confirm=async(prefix:string,page:{data:{items:{itemId:string}[]};revision:number})=>{
            const result=await post(prefix+'/practice',{action:'CONFIRM_PAGE',revision:page.revision,pageId:page.data.items[0].itemId},randomUUID(),actor.headers)
            expect(result.status).toBe(200)
          }
          const live=async(prefix:string)=>{
            const response=await fetch(origin+prefix+'/delivery',{headers:actor.headers})
            expect(response.status).toBe(200)
            return response.json()
          }
          const open=async(wave:string)=>{
            const result=await post('/enrollments/'+actor.id+'/attempts',{wave,resume:true},randomUUID(),actor.headers)
            expect(result.status).toBe(200)
            return '/attempts/'+result.data.attemptId+'/modules/'+result.data.modules[0].moduleId
          }
          const t1='/attempts/'+started.data.attemptId+'/modules/'+first.moduleId
          await confirm(t1,data)
          const partial=await live(t1)
          const t0=await open('T0')
          let baseline=await live(t0)
          for (let i=0;i<16 && baseline.data.items[0].type!=='MODULE_INSTRUCTION';i++) {
            await confirm(t0,baseline)
            baseline=await live(t0)
          }
          expect(baseline.data.items[0].type).toBe('MODULE_INSTRUCTION')
          expect((await live(t1)).data.items).toEqual(partial.data.items)
          await confirm(t1,partial)
          expect((await live(t1)).data.items[0].type).toBe('MODULE_INSTRUCTION')
          expect((await post(t0+'/practice',{action:'REPEAT_PRACTICE',pageId:baseline.data.items[0].itemId,revision:baseline.revision},randomUUID(),actor.headers)).status).toBe(200)
          expect((await live(t0)).data.items[0].type).toBe('PRACTICE_CHOICE')
          expect((await live(await open('T2'))).data.items[0].type).toBe('MODULE_INSTRUCTION')
          const entry=await live(t1)
          const opened=await post(t1+'/native/start',{revision:entry.revision,pageId:entry.data.items[0].itemId,instructionConfirm:'ACKNOWLEDGED'},randomUUID(),actor.headers)
          expect(opened.status).toBe(200)
          const formal=(await live(t1)).data.items[0]
          const headers={...actor.headers,'X-Teacher-Launch-Context':opened.data.launchContextToken}
          const save=(action:string,revision:number,more:Record<string,unknown>={})=>post(t1+'/native/draft',{action,revision,nodeKey:formal.itemId,...more},randomUUID(),headers,'PATCH')
          expect((await save('PRESENTED',1)).status).toBe(200)
          expect((await save('SELECT',2,{optionId:formal.options[0].optionId})).status).toBe(200)
          expect((await save('SELECT',3,{optionId:'DONT_KNOW'})).status).toBe(200)
          expect((await live(t1)).data.items[0].confidenceOptions).toEqual([])
          const next=await save('CONTINUE',4)
          expect(next.status).toBe(200)
          expect(next.data.currentNodeKey).not.toBe(formal.itemId)
          expect((await save('BACK',5,{nodeKey:next.data.currentNodeKey})).error.code).toBe('STAGE_LOCKED')
          expect((await save('SELECT',5,{optionId:formal.options[0].optionId})).error.code).toBe('STAGE_LOCKED')
        }
      }
    } finally {release=undefined}
  },60000)
  it.skipIf(!process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT)('requires a real entry click before opening the native child and restores only its encrypted fixed-choice draft',async()=>{
    const root=process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT!
    try {
      release={publication:loadPublicationCatalog(root,'A'),delivery:loadPracticeCatalog(root,'A')}
      const {path,studyId}=await activeTeacherStudy({...draft,selectedModules:[...release.publication.required]})
      const actor=await enrollVisit(path), other=await enrollVisit(path)
      const visit='/enrollments/'+actor.id+'/attempts', startBody={wave:'SINGLE',resume:true}
      const started=await post(visit,startBody,randomUUID(),actor.headers), id=started.data.attemptId
      const moduleId=started.data.modules[0].moduleId
      const slot='/attempts/'+id+'/modules/'+moduleId, native=slot+'/native'
      const read=async(path:string,headers:Record<string,string>=actor.headers)=>{
        const res=await fetch(origin+path,{headers})
        return {status:res.status,...await res.json()}
      }
      const launch=(revision:number,key=randomUUID(),headers=actor.headers)=>post(native+'/start',
        {revision,pageId:moduleId+'-ENTRY',instructionConfirm:'ACKNOWLEDGED'},key,headers)
      expect((await launch(1)).error.code).toBe('STAGE_LOCKED')
      expect(await db.situationalAttempt.count({where:{teacherAttemptId:id}})).toBe(0)
      let screen=await read(slot+'/delivery')
      for(let n=0;n<32 && screen.data.items[0].type!=='MODULE_INSTRUCTION';n++){
        expect((await post(slot+'/practice',{revision:screen.revision,pageId:screen.data.items[0].itemId,action:'CONFIRM_PAGE'},randomUUID(),actor.headers)).status).toBe(200)
        screen=await read(slot+'/delivery')
      }
      expect(screen.data.items[0].type).toBe('MODULE_INSTRUCTION')
      expect((await launch(screen.revision,randomUUID(),other.headers)).status).toBe(403)
      const key=randomUUID()
      const originalKey=process.env.DATA_PSEUDONYM_KEY
      try {
        delete process.env.DATA_PSEUDONYM_KEY
        const unavailable=await launch(screen.revision,key)
        expect(unavailable.status).toBe(503)
        expect(unavailable.error.code).toBe('NATIVE_RUNTIME_UNAVAILABLE')
        expect(await db.situationalAttempt.count({where:{teacherAttemptId:id}})).toBe(0)
      } finally {if (originalKey!==undefined) process.env.DATA_PSEUDONYM_KEY=originalKey}
      const [one,two]=await Promise.all([launch(screen.revision,key),launch(screen.revision,key)])
      expect(one.status).toBe(200)
      expect(one.data).toEqual(two.data)
      const childId=one.data.nativeAttemptId, token=one.data.launchContextToken
      expect(one.data).toMatchObject({moduleId,kind:'PARTICIPANT_RUNTIME',state:'IN_PROGRESS',nativeAttemptId:expect.any(String)})
      let revision=one.revision
      const headers={...actor.headers,'X-Teacher-Launch-Context':token}
      const parentStatus=await statusOf(id,actor.headers)
      expect(parentStatus.data.modules[0]).toMatchObject({state:'IN_PROGRESS',nativeAttemptId:childId})
      expect((await statusOf(id,{Cookie:cookie})).data.modules).toEqual([])
      expect((await read(native+'/draft')).status).toBe(403)
      expect((await read(native+'/draft',{Cookie:cookie,'X-Teacher-Launch-Context':token})).status).toBe(403)
      expect((await post(native+'/start',{revision,pageId:moduleId+'-ENTRY',instructionConfirm:'ACKNOWLEDGED'})).status).toBe(403)
      expect((await read(native+'/draft',{...other.headers,'X-Teacher-Launch-Context':token})).status).toBe(403)
      expect((await read(native+'/draft',{...actor.headers,'X-Teacher-Launch-Context':'1000000000.'+'0'.repeat(64)})).status).toBe(403)
      expect((await post(slot+'/practice',{revision,pageId:moduleId+'-ENTRY',action:'REPEAT_PRACTICE'},randomUUID(),actor.headers)).status).toBe(409)
      const first=(await read(slot+'/delivery')).data.items[0]
      const nodeKey=first.itemId, option=first.options[0].optionId
      expect(first.confidenceOptions).toEqual([])
      expect((await read(native+'/draft',headers)).data).toMatchObject({nativeDraftRevision:1,currentNodeKey:nodeKey,presented:false,optionId:null})
      const save=(body:Record<string,unknown>,key=randomUUID())=>post(native+'/draft',{nodeKey,...body},key,headers,'PATCH')
      expect((await save({action:'SELECT',revision:1,optionId:option})).error.code).toBe('EXPOSURE_REQUIRED')
      expect((await save({action:'PRESENTED',revision:1})).status).toBe(200)
      expect((await save({action:'SELECT',revision:2,optionId:'wrong-option'})).status).toBe(422)
      const saveKey=randomUUID(), val={action:'SELECT',revision:2,optionId:option}
      const stored=await save(val,saveKey)
      expect(stored.status).toBe(200)
      expect((await save(val,saveKey)).data).toEqual(stored.data)
      expect((await read(slot+'/delivery')).data.items[0].confidenceOptions).toEqual([])
      expect((await save({action:'CONFIDENCE',revision:3,value:75})).error.code).toBe('CONFIDENCE_UNAVAILABLE')
      expect((await save({action:'CONTINUE',revision:3})).status).toBe(200)
      expect((await read(slot+'/delivery')).data.items[0]).toMatchObject({currentStage:'CONFIDENCE',confidenceOptions:[25,50,75,95],options:[]})
      expect((await save({action:'SELECT',revision:4,optionId:'DONT_KNOW'})).error.code).toBe('STAGE_LOCKED')
      expect((await save({action:'CONFIDENCE',revision:4,value:75})).error.code).toBe('EXPOSURE_REQUIRED')
      expect((await save({action:'PRESENTED',revision:4})).status).toBe(200)
      const rated=await save({action:'CONFIDENCE',revision:5,value:75})
      expect(rated.status).toBe(200)
      revision=rated.revision
      const checkpoint={revision,currentModuleId:moduleId,currentNodeKey:nodeKey,nativeDraftRevision:6}
      expect((await post('/attempts/'+id+'/checkpoint',checkpoint,randomUUID(),actor.headers,'PATCH')).status).toBe(200)
      const resumeKey=randomUUID()
      const resumed=await post(visit,startBody,resumeKey,actor.headers)
      expect(resumed.data.modules[0]).toMatchObject({nativeAttemptId:childId,state:'IN_PROGRESS'})
      expect((await post(visit,startBody,resumeKey,actor.headers)).data).toEqual(resumed.data)
      const resumedHeaders={...actor.headers,'X-Teacher-Launch-Context':resumed.data.modules[0].launchContextToken}
      expect((await read(native+'/draft',resumedHeaders)).data).toMatchObject({currentNodeKey:nodeKey,nativeDraftRevision:6,optionId:option,confidence:75})
      const moved=await save({action:'CONTINUE',revision:6})
      expect(moved.status).toBe(200)
      const next=moved.data.currentNodeKey
      expect(next).not.toBe(nodeKey)
      expect((await save({action:'BACK',revision:7,nodeKey:next})).error.code).toBe('STAGE_LOCKED')
      expect((await save({action:'PRESENTED',revision:7,nodeKey:next})).status).toBe(200)
      expect((await save({action:'SELECT',revision:8,nodeKey:next,optionId:'DONT_KNOW'})).status).toBe(200)
      expect((await read(slot+'/delivery')).data.items[0].confidenceOptions).toEqual([])
      expect((await save({action:'CONFIDENCE',revision:9,nodeKey:next,value:50})).error.code).toBe('CONFIDENCE_UNAVAILABLE')
      expect((await save({action:'CONTINUE',revision:9,nodeKey:next})).data.currentNodeKey).not.toBe(next)
      const nativeRow=await db.situationalAttempt.findUniqueOrThrow({where:{id:childId}})
      expect(nativeRow).toMatchObject({userId:null,surveyAttemptId:null,compositeAttemptId:null,teacherAttemptId:id,teacherModuleId:moduleId,teacherDraftRevision:10})
      expect(nativeRow.teacherDraftCipher).not.toContain(nodeKey)
      expect(nativeRow.runtimeSnapshotEncrypted).not.toContain(nodeKey)
      await expect(db.situationalAttempt.update({where:{id:childId},data:{teacherModuleId:'other'}})).rejects.toThrow()
      await expect(db.situationalAttempt.update({where:{id:childId},data:{id:randomUUID()}})).rejects.toThrow()
      const commands=await db.teacherStudyCommand.findMany({where:{studyId,actorId:'survey-participant:'+actor.person.id},select:{result:true}})
      expect(JSON.stringify(commands)).not.toContain(token)
      expect(JSON.stringify(commands)).not.toContain('"optionId"')
      await db.teacherAttempt.update({where:{id},data:{state:'PAUSED'}})
      expect((await read('/attempts/'+id)).data.modules[0]).toMatchObject({state:'IN_PROGRESS',nativeAttemptId:childId,launchContextToken:null,expiresAt:null})
      expect((await read(native+'/draft',headers)).error.code).toBe('STAGE_LOCKED')
      const reopened=await post(visit,startBody,randomUUID(),actor.headers)
      const sealed=await post('/attempts/'+id+'/finalize',{expectedRevision:reopened.revision,receiptRefs:[],finalizeIncomplete:true},randomUUID(),actor.headers)
      expect(sealed.status).toBe(202)
      const reportJob=await db.teacherReportJob.findUniqueOrThrow({where:{id:sealed.data.reportJobId}})
      expect(reportJob.snapshot).toMatchObject({incomplete:true,modules:expect.arrayContaining([
        expect.objectContaining({moduleId,state:'IN_PROGRESS',nativeAttemptId:childId,receipt:null})])})
      expect((await post(visit,startBody,resumeKey,actor.headers)).data.modules[0]).toMatchObject({nativeAttemptId:childId,launchContextToken:null,expiresAt:null})
      expect((await read(native+'/draft',resumedHeaders)).error.code).toBe('STAGE_LOCKED')
      await expect(db.situationalAttempt.update({where:{id:childId},data:{teacherDraftRevision:{increment:1}}})).rejects.toThrow()
      expect(await db.situationalRawSubmission.count({where:{attemptId:childId}})).toBe(0)
      await post('/enrollments/'+actor.id+'/withdraw',{scope:'STOP_FUTURE',expectedRevision:1},randomUUID(),actor.headers)
      expect((await read(native+'/draft',headers)).error.code).toBe('WITHDRAWN')
      expect((await save(val,saveKey)).error.code).toBe('WITHDRAWN')
      await post('/enrollments/'+actor.id+'/withdraw',{scope:'DELETE_IDENTIFIABLE',expectedRevision:2},randomUUID(),actor.headers)
      expect(await db.situationalAttempt.count({where:{id:childId}})).toBe(0)
    } finally {release=undefined}
  },60000)
  it.skipIf(!process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT).each(['answers','skips','incomplete'] as const)('seals a C form with %s through native FINAL and binds only the verified receipt',async mode=>{
    const root=process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT!
    try {
      release={publication:loadPublicationCatalog(root,'C'),delivery:loadPracticeCatalog(root,'C')}
      const now=Date.now()
      await db.teacherProjectScope.update({where:{projectId},data:{cohortPlan:[{...schedule,
        actualStart:new Date(now-21*86400000).toISOString(),actualEnd:new Date(now-20*86400000).toISOString()}]}})
      const {path}=await activeTeacherStudy({...draft,scenario:'C',selectedModules:[...release.publication.required]})
      const actor=await enrollVisit(path,'east'), other=await enrollVisit(path,'east')
      const start=await post('/enrollments/'+actor.id+'/attempts',{wave:'T1',resume:true},randomUUID(),actor.headers)
      const {attemptId,attemptEpoch,modules}=start.data,moduleId=modules[0].moduleId
      const prefix='/attempts/'+attemptId+'/modules/',slot=prefix+moduleId
      const get=async(path:string)=>{const res=await fetch(origin+path,{headers:actor.headers});return {status:res.status,...await res.json()}}
      let page=await get(slot+'/delivery')
      for (let n=0;n<18 && page.data.items[0].type!=='MODULE_INSTRUCTION';n++) {
        expect((await post(slot+'/practice',{action:'CONFIRM_PAGE',pageId:page.data.items[0].itemId,revision:page.revision},randomUUID(),actor.headers)).status).toBe(200)
        page=await get(slot+'/delivery')
      }
      const startNative=await post(slot+'/native/start',{revision:page.revision,pageId:page.data.items[0].itemId,instructionConfirm:'ACKNOWLEDGED'},randomUUID(),actor.headers)
      expect(startNative.status).toBe(200)
      const child=startNative.data.nativeAttemptId
      const headers={...actor.headers,'X-Teacher-Launch-Context':startNative.data.launchContextToken}
      const responses=[{sceneKey:moduleId+'-ENTRY',channelKey:'instruction_confirm',responseValue:'ACKNOWLEDGED'}]
      let revision=1
      const save=async(action:string,nodeKey:string,more:Record<string,unknown>={})=>{
        const result=await post(slot+'/native/draft',{action,nodeKey,revision,...more},randomUUID(),headers,'PATCH')
        expect(result.status).toBe(200)
        revision=result.data.nativeDraftRevision
      }
      const submissionId=randomUUID(),definitionHash=page.data.definitionHash
      const forged={id:randomUUID(),teacherAttemptId:attemptId,moduleId,nativeAttemptId:child,nativeSubmissionId:submissionId,
        definitionHash,compiledRuntimeHash:page.data.compiledRuntimeHash,scoringVersion:'1',nativePayloadHash:'0'.repeat(64)}
      await expect(db.teacherModuleReceipt.create({data:forged})).rejects.toThrow()
      const submission=()=>({expectedModuleRevision:revision,nativeFinal:{submissionId,definitionHash,attemptEpoch,responses}})
      expect((await post(slot+'/submit',submission(),randomUUID(),actor.headers)).error.code).toBe('MODULES_PENDING')
      for (let n=0;n<12;n++) {
        const screen=(await get(slot+'/delivery')).data.items[0],node=screen.itemId
        expect(screen.currentStage).toBe('RESPONSE')
        await save('PRESENTED',node)
        if (mode==='skips') {await save('SKIP',node);continue}
        const option=screen.options[0].optionId
        await save('SELECT',node,{optionId:option})
        await save('CONTINUE',node)
        responses.push({sceneKey:node,channelKey:'answer',responseValue:option})
        if (n<8) {
          expect((await get(slot+'/delivery')).data.items[0].currentStage).toBe('CONFIDENCE')
          await save('PRESENTED',node)
          await save('CONFIDENCE',node,{value:75})
          await save('CONTINUE',node)
          responses.push({sceneKey:node,channelKey:'confidence',responseValue:'c75'})
        }
      }
      expect((await get(slot+'/delivery')).data.items[0].currentStage).toBe('END')
      const recovered=(await (await fetch(origin+slot+'/native/draft',{headers})).json()).data
      expect(recovered.confirmedResponses).toEqual(responses)
      const body=submission();body.nativeFinal.responses=recovered.confirmedResponses
      const bad={...body,nativeFinal:{...body.nativeFinal,responses:[...responses,{...responses[0]}]}}
      expect((await post(slot+'/submit',bad,randomUUID(),actor.headers)).error.code).toBe('NATIVE_FINAL_CONFLICT')
      const altered={...body,nativeFinal:{...body.nativeFinal,researchCapture:{captureVersion:'situational-capture-v1',definitionHash,assignmentIdentity:'0'.repeat(64),events:[]}}}
      expect((await post(slot+'/submit',altered,randomUUID(),actor.headers)).error.code).toBe('NATIVE_FINAL_CONFLICT')
      expect((await post(slot+'/submit',body,randomUUID(),other.headers)).status).toBe(403)
      expect((await post(slot+'/submit',body)).status).toBe(403)
      expect((await post(slot+'/submit',{...body,expectedModuleRevision:1},randomUUID(),actor.headers)).error.code).toBe('REVISION_CONFLICT')
      expect(await db.teacherModuleReceipt.count({where:{teacherAttemptId:attemptId}})).toBe(0)
      const key=randomUUID()
      const [one,two]=await Promise.all([post(slot+'/submit',body,key,actor.headers),post(slot+'/submit',body,key,actor.headers)])
      expect(one.status).toBe(200)
      expect(two.status).toBe(200)
      expect(two.data).toEqual(one.data)
      const receipt=one.data.receipt
      expect(one.data).toEqual({moduleStatus:'SUBMITTED',reportStatus:'NOT_READY',receipt:{protocol:'SITUATIONAL_NATIVE_V1',
        attemptId:child,submissionId,payloadHash:expect.stringMatching(/^[0-9a-f]{64}$/)}})
      expect((await post(slot+'/submit',body,randomUUID(),actor.headers)).data.receipt).toEqual(receipt)
      expect((await post(slot+'/submit',{...body,nativeFinal:{...body.nativeFinal,submissionId:randomUUID()}},randomUUID(),actor.headers)).error.code).toBe('NATIVE_RECEIPT_CONFLICT')
      const raw=await db.situationalRawSubmission.findUniqueOrThrow({where:{attemptId:child}})
      expect(raw.payloadHash).toBe(receipt.payloadHash)
      const payload=decryptUnifiedRuntimePayload<SituationalRawSubmissionPayloadV1>(raw.payloadEncrypted)
      expect(payload.responses.map(({sceneKey,channelKey,responseValue})=>({sceneKey,channelKey,responseValue}))).toEqual(responses)
      expect(payload.researchCapture?.events.filter(e=>e.type==='NODE_EXPOSED')).toHaveLength(13)
      expect(payload.researchCapture?.unansweredReasons).toHaveLength(mode==='skips'?12:0)
      const saved=await db.teacherModuleReceipt.findUniqueOrThrow({where:{teacherAttemptId_moduleId:{teacherAttemptId:attemptId,moduleId}}})
      await expect(db.teacherModuleReceipt.update({where:{id:saved.id},data:{nativePayloadHash:'0'.repeat(64)}})).rejects.toThrow()
      expect((await get('/attempts/'+attemptId)).data.modules[0]).toMatchObject({state:'SUBMITTED',nativeAttemptId:child,launchContextToken:null})
      expect((await get(slot+'/delivery')).error.code).toBe('MODULE_LOCKED')
      expect((await get(prefix+modules[1].moduleId+'/delivery')).status).toBe(200)
      const slotId=modules[1].moduleId
      expect(slotId).toBe('C-REVISION')
      const refs=[receipt]
      if (mode!=='incomplete') {
        const work=prefix+slotId
        let workPage=await get(work+'/delivery')
        for (let n=0;n<24 && workPage.data.items[0].type!=='MODULE_INSTRUCTION';n++) {
          expect((await post(work+'/practice',{revision:workPage.revision,pageId:workPage.data.items[0].itemId,action:'CONFIRM_PAGE'},randomUUID(),actor.headers)).status).toBe(200)
          workPage=await get(work+'/delivery')
        }
        const source=JSON.parse(readFileSync(join(root,'seeds/C_bank.json'),'utf8')).items as {itemId:string;moduleId:string;
          stages:{stageId:string;text?:string;responseFields?:{fieldId:string;maxCharacters:number}[];responseMaxCharacters?:number}[]}[]
        const task=source.find(item=>item.moduleId===slotId)!
        const launch=await post(work+'/native/start',{revision:workPage.revision,pageId:slotId+'-ENTRY',instructionConfirm:'ACKNOWLEDGED'},randomUUID(),actor.headers)
        expect(launch.status).toBe(200)
        const proof={...actor.headers,'X-Teacher-Launch-Context':launch.data.launchContextToken}
        let rev=1
        const saveWork=async(action:string,nodeKey:string,more:Record<string,unknown>={},expected=200)=>{
          const result=await post(work+'/native/draft',{action,nodeKey,revision:rev,...more},randomUUID(),proof,'PATCH')
          expect(result.status).toBe(expected)
          if (result.status===200) rev=result.data.nativeDraftRevision
        }
        const recover=async()=>{
          const res=await fetch(origin+work+'/native/draft',{headers:proof})
          expect(res.status).toBe(200)
          return (await res.json()).data
        }
        const rawFields=[{sceneKey:slotId+'-ENTRY',channelKey:'instruction_confirm',responseValue:'ACKNOWLEDGED'}]
        for (const stage of task.stages) {
          const res=await fetch(origin+work+'/delivery',{headers:actor.headers}),screen=(await res.json()).data.items[0]
          const node=task.itemId+'-'+stage.stageId
          expect(screen).toMatchObject({itemId:node,currentStage:stage.stageId})
          if (stage.stageId==='FEEDBACK') {
            await saveWork('READ_FEEDBACK',node,{},409)
            expect(screen.unlockedTeachingText===stage.text).toBe(true)
            await saveWork('PRESENTED',node,{deliveryRef:res.headers.get('X-Teacher-Feedback-Delivery'),
              feedbackHash:createHash('sha256').update(screen.unlockedTeachingText).digest('hex')})
            await saveWork('READ_FEEDBACK',node)
            rawFields.push({sceneKey:node,channelKey:'feedback_confirm',responseValue:'ACKNOWLEDGED'})
            continue
          }
          if (stage.stageId==='INITIAL') {
            expect(screen.unlockedTeachingText).toBe('')
            await saveWork('PRESENTED',task.itemId+'-REVISED',{},409)
          } else {
            expect(screen.unlockedTeachingText===task.stages[1].text).toBe(true)
            await saveWork('WRITE_FIELD',task.itemId+'-INITIAL',{fieldId:'text',text:'旧稿'},409)
          }
          const columns=stage.responseFields??[{fieldId:'text',maxCharacters:stage.responseMaxCharacters!}]
          expect(screen.responseFields.map((v:{fieldId:string;maxUtf16Length:number})=>[v.fieldId,v.maxUtf16Length])).toEqual(columns.map(v=>[v.fieldId,v.maxCharacters]))
          await saveWork('PRESENTED',node)
          if ((mode==='answers' && stage.stageId==='INITIAL') || (mode==='skips' && stage.stageId==='REVISED')) {
            await saveWork('SKIP',node)
            continue
          }
          if (stage.stageId==='RATIONALE' && mode==='answers') expect(screen.stimulusText).toContain('合成 REVISED')
          for (const col of columns) {
            const value='  合成 '+stage.stageId+' '+col.fieldId+'  '
            await saveWork('WRITE_FIELD',node,{fieldId:col.fieldId,text:value})
            rawFields.push({sceneKey:node,channelKey:col.fieldId,responseValue:value})
          }
          const resumed=await post('/enrollments/'+actor.id+'/attempts',{wave:'T1',resume:true},randomUUID(),actor.headers)
          proof['X-Teacher-Launch-Context']=resumed.data.modules.find((v:{moduleId:string})=>v.moduleId===slotId).launchContextToken
          expect(await recover()).toMatchObject({currentNodeKey:node,presented:true,fields:Object.fromEntries(rawFields.filter(f=>f.sceneKey===node).map(f=>[f.channelKey,f.responseValue]))})
          await saveWork('CONFIRM_WORK',node)
        }
        const end=await recover()
        expect(end.confirmedResponses).toEqual(rawFields)
        const result=await post(work+'/submit',{expectedModuleRevision:rev,nativeFinal:{submissionId:randomUUID(),attemptEpoch,
          definitionHash:workPage.data.definitionHash,responses:end.confirmedResponses}},randomUUID(),actor.headers)
        expect(result.status).toBe(200)
        refs.push(result.data.receipt)
        const raw=await db.situationalRawSubmission.findUniqueOrThrow({where:{attemptId:launch.data.nativeAttemptId}})
        const payload=decryptUnifiedRuntimePayload<SituationalRawSubmissionPayloadV1>(raw.payloadEncrypted)
        const missingStage=task.itemId+(mode==='answers'?'-INITIAL':'-REVISED')
        expect(payload.researchCapture?.unansweredReasons).toHaveLength(mode==='answers'?1:3)
        expect(payload.researchCapture?.unansweredReasons?.every(r=>r.nodeKey===missingStage && r.reason==='PARTICIPANT_SKIPPED')).toBe(true)
        const snapshot=await db.situationalAttempt.findUniqueOrThrow({where:{id:launch.data.nativeAttemptId}})
        expect(decryptUnifiedRuntimePayload<{metrics:unknown[]}>(snapshot.resultEncrypted!).metrics).toEqual([])
      }
      const latest=await get('/attempts/'+attemptId+'/receipts')
      expect(latest.data.receiptRefs).toHaveLength(refs.length)
      const sealed=await post('/attempts/'+attemptId+'/finalize',{receiptRefs:refs,finalizeIncomplete:mode==='incomplete',expectedRevision:latest.revision},randomUUID(),actor.headers)
      expect(sealed.status).toBe(202)
      expect((await post(slot+'/submit',body,key,actor.headers)).data).toEqual(one.data)
      expect((await get(prefix+modules[1].moduleId+'/delivery')).error.code).toBe('STAGE_LOCKED')
      await post('/enrollments/'+actor.id+'/withdraw',{scope:'STOP_FUTURE',expectedRevision:1},randomUUID(),actor.headers)
      expect((await post(slot+'/submit',body,key,actor.headers)).error.code).toBe('WITHDRAWN')
      await post('/enrollments/'+actor.id+'/withdraw',{scope:'DELETE_IDENTIFIABLE',expectedRevision:2},randomUUID(),actor.headers)
      expect(await db.teacherModuleReceipt.findUnique({where:{id:saved.id}})).toBeNull()
      expect(await db.situationalRawSubmission.findUnique({where:{attemptId:child}})).toBeNull()
    } finally {release=undefined}
  },90000)

  async function staffAuthor() {
    const user=await db.user.create({data:{username:'synthetic-author-'+randomUUID(),accountDomain:'SURVEY',passwordHash:'synthetic-only'}})
    const login='r'+randomUUID().replace(/-/g,'').slice(0,18)
    await db.surveyAccount.create({data:{userId:user.id,loginName:login,normalizedLogin:login}})
    await db.surveyResearcherGrant.create({data:{userId:user.id,status:'ACTIVE',grantedBy:ownerId}})
    await db.surveyMfaCredential.create({data:{userId:user.id,enabled:true,secretCipher:'synthetic-only'}})
    function session(tokenVersion:number) {
      const token=generateToken({userId:user.id,username:user.username,role:user.role,accountDomain:'SURVEY',tokenVersion,mfaVerifiedAt:Math.floor(Date.now()/1000)})
      return {Cookie:'huisurvey_research_session='+token+'; huisurvey_research_csrf='+csrf}
    }
    return {id:user.id,headers:session(user.tokenVersion),session}
  }

  it.skipIf(!process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT || !fixtureOwner).each(['A','C'] as const)(
    'binds external evidence authors to their own assigned work in scenario %s',async scenario=>{
    const root=process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT!
    try {
      release={publication:loadPublicationCatalog(root,scenario),delivery:loadPracticeCatalog(root,scenario)}
      const host=scenario==='A',modules=host?['A-INTERVIEW','A-MICROTEACH']:['C-PRACTICE']
      const date=(days:number)=>new Date(Date.now()-days*86400000).toISOString()
      if (!host) await db.teacherProjectScope.update({where:{projectId},data:{cohortPlan:[{...schedule,plannedStart:date(22),plannedEnd:date(21),actualStart:date(22),actualEnd:date(21)}]}})
      const {path,studyId}=await activeTeacherStudy({...draft,scenario,selectedModules:[...new Set([...release.publication.required,...modules])]})
      const person=await enrollVisit(path,host?null:'east'),other=await enrollVisit(path,host?null:'east')
      const begin=(actor:typeof person)=>post('/enrollments/'+actor.id+'/attempts',{wave:host?'SINGLE':'T2',resume:true},randomUUID(),actor.headers)
      const visit=await begin(person),wrong=await begin(other)
      expect(visit.status).toBe(200)
      const attemptId=visit.data.attemptId, endpoint='/attempts/'+attemptId+'/evidence-artifacts'
      const author=await staffAuthor(),peer=await staffAuthor()
      const get=async(url:string,headers:Record<string,string>)=>{
        const result=await fetch(origin+url,{headers})
        return {status:result.status,...await result.json()}
      }
      for (const itemId of host?['A-I01','A-T01']:['C-PRACTICE-OBSERVER']) {
        const material=release.delivery.humanMaterials!.find(m=>m.itemId===itemId)!
        const unit=randomUUID()
        const assignment={id:randomUUID(),teacherAttemptId:attemptId,actorUserId:author.id,itemId,sourceType:material.sourceType,
          observationUnitId:unit,seat:host?'HOST':'FIRST_OBSERVER',contentHash:material.contentHash,
          authorityRef:'synthetic independent assignment',validFrom:date(1),validUntil:date(-1)}
        await expect(runtime.teacherEvidenceAuthorAssignment.create({data:assignment})).rejects.toThrow()
        await db.teacherEvidenceAuthorAssignment.create({data:assignment})
        const inbox=await get('/evidence-assignments',author.headers)
        expect(inbox.data).toEqual({items:[{assignmentId:assignment.id,itemId,sourceType:material.sourceType}],nextCursor:null})
        expect((await get('/evidence-assignments',peer.headers)).data.items).toEqual([])
        const form='/evidence-assignments/'+assignment.id
        expect((await get(form,{Cookie:cookie})).status).toBe(403)
        expect((await get(form,peer.headers)).status).toBe(403)
        expect((await get(form,{...author.headers,Authorization:person.headers.Authorization})).status).toBe(403)
        expect((await get(form,{...author.headers,'X-Survey-Project-Id':randomUUID()})).status).toBe(403)
        const screen=await get(form,author.headers)
        expect(screen.status,screen.error?.code).toBe(200)
        expect(screen.data).toMatchObject({attemptId,assignmentId:assignment.id,itemId,observationUnitId:unit,observation:null})
        expect(Object.keys(screen.data)).not.toContain('participantPseudonym')
        if (host) expect(Object.keys(screen.data.material)).not.toContain('rubric')
        const fields=host ? screen.data.material.fields.map((fieldId:string)=>({fieldId,text:'Synthetic host record'})) :
          [{fieldId:'lessonPseudonym',text:'Synthetic lesson'},{fieldId:'context',text:'Synthetic classroom'},
            ...screen.data.dimensions.map((d:{fields:{opportunityStatus:string}})=>({fieldId:d.fields.opportunityStatus,text:'NOT_OBSERVABLE'}))]
        const body={itemId,sourceType:material.sourceType,observationUnitId:unit,observedAt:date(1),durationMinutes:15,expectedRevision:0,fields}
        expect((await post(endpoint,body,randomUUID(),person.headers)).status).toBe(403)
        expect((await post('/attempts/'+wrong.data.attemptId+'/evidence-artifacts',body,randomUUID(),author.headers)).status).toBe(403)
        expect((await post(endpoint,{...body,observationUnitId:randomUUID()},randomUUID(),author.headers)).status).toBe(403)
        expect((await post(endpoint,{...body,fields:[{fieldId:'private-extra',text:'synthetic'}]},randomUUID(),author.headers)).status).toBe(422)
        const key=randomUUID()
        const [first,retry]=await Promise.all([post(endpoint,body,key,author.headers),post(endpoint,body,key,author.headers)])
        expect(first.status,first.error?.code).toBe(201)
        expect(first.data).toEqual(retry.data)
        if (itemId==='A-I01') {
          const coordinatorSeat={...assignment,id:randomUUID(),actorUserId:ownerId,observationUnitId:randomUUID()}
          await db.teacherEvidenceAuthorAssignment.create({data:coordinatorSeat})
          const existing=await db.teacherStudyCommand.findFirstOrThrow({where:{actorId:ownerId,studyId}})
          const {canonicalHash}=await import('../../modules/assessment-runtime/canonical')
          let command:ReturnType<typeof post>|undefined
          try {
            await db.$transaction(async tx=>{
              const digest=canonicalHash([ownerId,existing.idempotencyKey])
              const [blocker]=await tx.$queryRaw<{pid:number}[]>`SELECT pg_backend_pid() AS pid FROM pg_advisory_xact_lock(hashtextextended(${digest},0))`
              command=post(endpoint,{...body,observationUnitId:coordinatorSeat.observationUnitId},existing.idempotencyKey)
              await waitForWaiter(tx,blocker.pid)
              await tx.$queryRaw`SELECT id FROM teacher_studies WHERE id=${studyId}::uuid FOR UPDATE NOWAIT`
            })
          } finally { if (command) expect((await command).error.code).toBe('IDEMPOTENCY_CONFLICT') }
        }
        const record='/evidence-artifacts/'+first.data.artifactId
        expect((await get(record,person.headers)).status).toBe(403)
        expect((await get(record,{Cookie:cookie})).status).toBe(403)
        if (!host) {
          const otherSeat={...assignment,id:randomUUID(),seat:'SECOND_OBSERVER',actorUserId:peer.id}
          await expect(db.teacherEvidenceAuthorAssignment.create({data:{...otherSeat,actorUserId:author.id}})).rejects.toThrow()
          await db.teacherEvidenceAuthorAssignment.create({data:otherSeat})
          expect((await get('/evidence-assignments/'+otherSeat.id,peer.headers)).data.observation).toBeNull()
          expect((await get(record,peer.headers)).status).toBe(403)
          const second=await post(endpoint,{...body,fields:fields.map((f:{fieldId:string;text:string})=>f.fieldId==='context'?{...f,text:'Different synthetic observation'}:f)},randomUUID(),peer.headers)
          expect(second.status).toBe(201)
          expect(second.data.artifactId).not.toBe(first.data.artifactId)
          expect((await get('/evidence-artifacts/'+second.data.artifactId,author.headers)).status).toBe(403)
        }
        const ending={expectedRevision:1,faithfulAndDeidentified:true}
        expect((await post(record+'/seal',ending,randomUUID(),peer.headers)).status).toBe(403)
        const sealed=await post(record+'/seal',ending,randomUUID(),author.headers)
        expect(sealed.data).toMatchObject({revision:2,state:'SEALED',sourceHash:first.data.sourceHash})
        expect((await get(record,author.headers)).data).toEqual(sealed.data)
        const stored=await db.teacherEvidenceArtifact.findUniqueOrThrow({where:{id:first.data.artifactId}})
        expect(stored.authorAssignmentId).toBe(assignment.id)
        expect(stored.payloadCipher).not.toContain('Synthetic')
        expect(await db.teacherStudyCommand.count({where:{evidenceArtifactId:stored.id}})).toBe(2)
        if (itemId==='C-PRACTICE-OBSERVER') {
          let oldSession:ReturnType<typeof get>|undefined
          try {
            await db.$transaction(async tx=>{
              const [blocker]=await tx.$queryRaw<{pid:number}[]>`SELECT pg_backend_pid() AS pid FROM survey_participants WHERE id=${person.person.id} FOR UPDATE`
              oldSession=get(record,author.headers)
              await waitForWaiter(tx,blocker.pid)
              const rotated=await tx.user.update({where:{id:author.id},data:{tokenVersion:{increment:1}}})
              author.headers=author.session(rotated.tokenVersion)
            })
          } finally { if(oldSession) expect((await oldSession).status).toBe(403) }
          // A genuinely renewed session can access its record until the underlying assignment is revoked.
          expect((await get(record,author.headers)).status).toBe(200)
        }
        await db.teacherEvidenceAuthorAssignment.update({where:{id:assignment.id},data:{revokedAt:new Date()}})
        expect((await get(record,author.headers)).status).toBe(403)
        expect((await post(endpoint,body,key,author.headers)).status).toBe(403)
        expect((await get(form,author.headers)).status).toBe(403)
        expect((await get('/evidence-assignments',author.headers)).data.items).toEqual([])
      }
      expect(await db.teacherModuleReceipt.count({where:{teacherAttemptId:attemptId}})).toBe(0)
      const deleted=await post('/enrollments/'+person.id+'/withdraw',{scope:'DELETE_IDENTIFIABLE',expectedRevision:1},randomUUID(),person.headers)
      expect(deleted.status,deleted.error?.code).toBe(202)
      expect(await db.teacherEvidenceAuthorAssignment.count({where:{teacherAttemptId:attemptId}})).toBe(0)
      expect(await db.teacherEvidenceArtifact.count({where:{teacherAttemptId:attemptId}})).toBe(0)
      expect(await db.teacherStudyCommand.count({where:{studyId,actorId:{in:[author.id,peer.id]}}})).toBe(0)
    } finally { release=undefined }
  },90000)

  it.skipIf(!process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT)('shows each assigned reviewer only the blind sealed A work and its scorable fields',async()=>{
    const root=process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT!
    try {
      release={publication:loadPublicationCatalog(root,'A'),delivery:loadPracticeCatalog(root,'A')}
      const date=(days:number)=>new Date(Date.now()-days*86400000).toISOString()
      const {path}=await activeTeacherStudy({...draft,scenario:'A',selectedModules:[...new Set([...release.publication.required,'A-INTERVIEW','A-MICROTEACH'])]})
      const person=await enrollVisit(path)
      const started=await post('/enrollments/'+person.id+'/attempts',{wave:'SINGLE',resume:true},randomUUID(),person.headers)
      const attemptId=started.data.attemptId,writePath='/attempts/'+attemptId+'/evidence-artifacts'
      const author=await staffAuthor(),first=await staffAuthor(),second=await staffAuthor(),third=await staffAuthor()
      const ratingIds:string[]=[],resultIds:string[]=[]
      const get=async(url:string,headers:Record<string,string>)=>{
        const res=await fetch(origin+url,{headers})
        return {status:res.status,...await res.json()}
      }
      expect((await get('/rating-queue',{Cookie:cookie})).status).toBe(403)
      for (const itemId of ['A-I01','A-T01']) {
        const material=release.delivery.humanMaterials!.find(m=>m.itemId===itemId)!
        const unit=randomUUID(),authId=randomUUID()
        await db.teacherEvidenceAuthorAssignment.create({data:{id:authId,teacherAttemptId:attemptId,actorUserId:author.id,itemId,sourceType:material.sourceType,
          observationUnitId:unit,seat:'HOST',contentHash:material.contentHash,authorityRef:'Synthetic host',validFrom:date(1),validUntil:date(-1)}})
        const form=await get('/evidence-assignments/'+authId,author.headers)
        const fields=form.data.material.fields.map((fieldId:string)=>({fieldId,text:fieldId==='administrationNotes'?'PRIVATE ADMIN NOTE':'Synthetic '+fieldId+' 📚'}))
        const written=await post(writePath,{itemId,sourceType:material.sourceType,observationUnitId:unit,
          observedAt:date(1),durationMinutes:15,expectedRevision:0,fields},randomUUID(),author.headers)
        const id=written.data.artifactId,record='/evidence-artifacts/'+id
        const base={artifactId:id,authorityRef:'Synthetic reviewer',validFrom:date(1),validUntil:date(-1),sourceHash:written.data.sourceHash}
        const seat1={...base,id:randomUUID(),actorUserId:first.id,seat:'FIRST'},seat2={...base,id:randomUUID(),actorUserId:second.id,seat:'SECOND'}
        await expect(db.teacherArtifactRatingAssignment.create({data:seat1})).rejects.toThrow()
        expect((await post(record+'/seal',{expectedRevision:1,faithfulAndDeidentified:true},randomUUID(),author.headers)).status).toBe(200)
        await expect(runtime.teacherArtifactRatingAssignment.create({data:seat1})).rejects.toThrow()
        await expect(db.teacherArtifactRatingAssignment.create({data:{...seat2,actorUserId:author.id}})).rejects.toThrow()
        if(itemId==='A-T01') await expect(db.teacherArtifactRatingAssignment.create({data:{...seat1,actorUserId:author.id}})).rejects.toThrow()
        await expect(db.teacherArtifactRatingAssignment.create({data:{...seat1,sourceHash:'f'.repeat(64)}})).rejects.toThrow()
        if (itemId==='A-I01') {
          const hostFirst={...seat1,id:randomUUID(),actorUserId:author.id}
          const issuer=new PrismaClient({datasources:{db:{url:fixtureOwner??url}}})
          try {
            await issuer.$transaction(async issuing=>{
              const [writer]=await issuing.$queryRaw<{pid:number}[]>`SELECT pg_backend_pid() AS pid`
              let assigning:Promise<unknown>|undefined
              try {
                await db.$transaction(async tx=>{
                  const [blocker]=await tx.$queryRaw<{pid:number}[]>`SELECT pg_backend_pid() AS pid FROM survey_participants WHERE id=${person.person.id} FOR UPDATE`
                  assigning=issuing.teacherArtifactRatingAssignment.create({data:hostFirst}).then(r=>r)
                  // Poll the already-connected provisioning backend directly. A new backend can be absent from a cached pg_stat_activity snapshot.
                  let waiting=false
                  for(let i=0;i<100 && !waiting;i++){
                    const [state]=await tx.$queryRaw<{waiting:boolean}[]>`SELECT ${blocker.pid}::int=ANY(pg_blocking_pids(${writer.pid}::int)) AS waiting`
                    waiting=state.waiting
                    if(!waiting) await new Promise(resolve=>setTimeout(resolve,10))
                  }
                  expect(waiting).toBe(true)
                  await tx.$queryRaw`SELECT id FROM teacher_evidence_artifacts WHERE id=${id}::uuid FOR UPDATE NOWAIT`
                })
              } finally {if(assigning) await assigning}
            })
          } finally {await issuer.$disconnect()}
          const hostWork=await get('/ratings/'+hostFirst.id+'/work',author.headers)
          expect(hostWork.status).toBe(200)
          expect(Object.keys(hostWork.data.sources[0].fields)).not.toContain('administrationNotes')
          const dual=await get(record,author.headers)
          expect(dual.data.fields.some((f:{fieldId:string})=>f.fieldId==='administrationNotes')).toBe(false)
          expect((await get(record+'?view=rating',author.headers)).data).toEqual(dual.data)
          expect((await get(record+'?view=author',author.headers)).data.fields).toEqual(fields)
          await db.teacherArtifactRatingAssignment.update({where:{id:hostFirst.id},data:{revokedAt:new Date()}})
          expect((await get(record+'?view=rating',author.headers)).status).toBe(403)
        }
        await db.teacherArtifactRatingAssignment.create({data:seat1})
        await expect(db.teacherArtifactRatingAssignment.create({data:{...seat2,actorUserId:first.id}})).rejects.toThrow()
        await db.teacherArtifactRatingAssignment.create({data:seat2})
        const judge={...base,id:randomUUID(),actorUserId:third.id,seat:'ADJUDICATOR'},judgePath='/ratings/'+judge.id+'/work'
        await expect(db.teacherArtifactRatingAssignment.create({data:{...judge,actorUserId:first.id}})).rejects.toThrow()
        await db.teacherArtifactRatingAssignment.create({data:judge})
        expect((await get(judgePath,third.headers)).status).toBe(403)
        const inbox=await get('/rating-queue',first.headers)
        expect(inbox.status,inbox.error?.code).toBe(200)
        expect(inbox.data.items).toHaveLength(1)
        const own=inbox.data.items[0]
        expect(own).toEqual({ratingId:seat1.id,itemId,assignmentRole:'FIRST',evidenceSourceRefs:[id],taskTitle:expect.any(String),rubricVersion:'1.0.0',responseSnapshotHash:expect.stringMatching(/^[0-9a-f]{64}$/)})
        const work='/ratings/'+seat1.id+'/work'
        expect((await get(work,second.headers)).status).toBe(403)
        expect((await get(work,{Cookie:cookie})).status).toBe(403)
        expect((await get(work,{...first.headers,'X-Survey-Project-Id':randomUUID()})).status).toBe(403)
        expect((await get(work,person.headers)).status).toBe(401)
        expect((await get(work,{...first.headers,Authorization:person.headers.Authorization})).status).toBe(403)
        const detail=await get(work,first.headers)
        expect(detail.data.material.rubric).toHaveLength(itemId==='A-I01'?3:4)
        const visible=fields.filter((f:{fieldId:string})=>f.fieldId!=='administrationNotes')
        expect(detail.data.sources[0].fields).toEqual(Object.fromEntries(visible.map((f:{fieldId:string;text:string})=>[f.fieldId,f.text])))
        const serialized=JSON.stringify(detail.data)
        for(const privateValue of [person.person.id,attemptId,authId,seat2.id,unit,author.id,'PRIVATE ADMIN NOTE','administrationNotes','participantPseudonym']) {
          expect(serialized.includes(privateValue)).toBe(false)
        }
        const independent=await get('/ratings/'+seat2.id+'/work',second.headers)
        expect(independent.data.item.responseSnapshotHash).toBe(own.responseSnapshotHash)
        expect((await get(record,first.headers)).data.fields).toEqual(visible)
        expect((await post(record+'/seal',{expectedRevision:2,faithfulAndDeidentified:true},randomUUID(),first.headers)).status).toBe(403)
        const dimIds:string[]=detail.data.material.rubric.map((d:{dimensionId:string})=>d.dimensionId)
        const source=detail.data.sources[0],fieldId=visible[0].fieldId,quote=visible[0].text
        const span={sourceKind:'EVIDENCE_ARTIFACT',sourceRef:source.sourceRef,fieldId,start:0,end:quote.length,quote}
        const summary='Synthetic reviewer independently recorded literal evidence in the observed work.'
        const draftFor=(scores:number[],revision=1)=>({dimensionScores:Object.fromEntries(dimIds.map((d,i)=>[d,scores[i]])),
          evidenceSpans:[span],comment:summary,responseSnapshotHash:own.responseSnapshotHash,revision})
        const firstScores=dimIds.map((_,i)=>itemId==='A-I01'?2:[3,1,2,2][i])
        const secondScores=dimIds.map((_,i)=>itemId==='A-I01'?2:[1,3,2,2][i])
        const save=(seat:string,body:unknown,headers:Record<string,string>,key=randomUUID())=>post('/ratings/'+seat+'/draft',body,key,headers,'PUT')
        const submit=(seat:string,rev:number,headers:Record<string,string>,key=randomUUID())=>post('/ratings/'+seat+'/submit',{expectedRevision:rev},key,headers)
        expect((await save(seat1.id,draftFor(firstScores),second.headers)).status).toBe(403)
        expect((await submit(seat1.id,1,first.headers)).status).toBe(422)
        expect((await save(seat1.id,{...draftFor(firstScores),responseSnapshotHash:'e'.repeat(64)},first.headers)).error.code).toBe('SNAPSHOT_CONFLICT')
        expect((await save(seat1.id,{...draftFor(firstScores),evidenceSpans:[{...span,sourceRef:randomUUID()}]},first.headers)).status).toBe(422)
        expect((await save(seat1.id,{...draftFor(firstScores),evidenceSpans:[{...span,end:span.end-1}]},first.headers)).status).toBe(422)
        const one={...draftFor(firstScores),dimensionScores:{[dimIds[0]]:firstScores[0]}}
        const key=randomUUID()
        const draftPair=await Promise.all([save(seat1.id,one,first.headers,key),save(seat1.id,one,first.headers,key)])
        expect(draftPair.map(r=>r.status)).toEqual([200,200])
        expect(draftPair[0].data).toEqual({ratingId:seat1.id,revision:2,state:'DRAFT'})
        expect(draftPair[1].data).toEqual(draftPair[0].data)
        expect((await submit(seat1.id,2,first.headers)).status).toBe(422)
        expect((await save(seat1.id,draftFor(firstScores),first.headers)).error.code).toBe('REVISION_CONFLICT')
        expect((await save(seat1.id,{...one,comment:'Different synthetic summary'},first.headers,key)).error.code).toBe('IDEMPOTENCY_CONFLICT')
        expect((await get(work,first.headers)).data.ownRating.dimensions[dimIds[0]].evidenceSpans).toEqual([span])
        expect((await get('/ratings/'+seat2.id+'/work',second.headers)).data.ownRating.dimensions).toEqual({})
        const remaining=draftFor(firstScores,2)
        delete remaining.dimensionScores[dimIds[0]]
        expect((await save(seat1.id,remaining,first.headers)).data.revision).toBe(3)
        expect((await submit(seat1.id,3,first.headers)).data).toEqual({ratingId:seat1.id,revision:4,state:'RATING_PENDING'})
        expect((await save(seat1.id,draftFor(firstScores,4),first.headers)).error.code).toBe('STAGE_LOCKED')
        const sealed=await db.teacherArtifactRating.findUniqueOrThrow({where:{id:seat1.id}})
        expect(sealed.marksCipher.includes(summary)).toBe(false)
        await expect(db.teacherArtifactRating.update({where:{id:sealed.id},data:{revision:{increment:1}}})).rejects.toThrow()
        expect((await get(judgePath,third.headers)).status).toBe(403)
        expect((await save(judge.id,draftFor(secondScores),third.headers)).status).toBe(403)
        expect((await save(seat2.id,draftFor(secondScores),second.headers)).data.revision).toBe(2)
        const finishKey=randomUUID()
        const finished=await submit(seat2.id,2,second.headers,finishKey)
        const phase=itemId==='A-I01'?'FINAL':'ADJUDICATION_PENDING'
        expect(finished.data).toEqual({ratingId:seat2.id,revision:3,state:phase})
        expect((await submit(seat2.id,2,second.headers,finishKey)).data).toEqual(finished.data)
        const results=await db.teacherArtifactRatingResult.findMany({where:{artifactId:id},orderBy:{computedAt:'asc'}})
        expect(results.map(r=>r.state)).toEqual(['RATING_PENDING',phase])
        const {decryptField}=await import('../../utils/encryption')
        const scored=decryptField<{facts:{earned:number|null;meanAbsoluteDifference:number;adjudicationRequired:boolean}}>(results[1].factsCipher)
        expect(scored.facts.earned).toBe(itemId==='A-I01'?6:null)
        expect(scored.facts.adjudicationRequired).toBe(itemId==='A-T01')
        expect(scored.facts.meanAbsoluteDifference).toBe(itemId==='A-I01'?0:1)
        const arbitration=await get(judgePath,third.headers)
        if (phase==='ADJUDICATION_PENDING') {
          expect(arbitration.status).toBe(200)
          expect((await get('/rating-queue',third.headers)).data.items.map((r:{assignmentRole:string})=>r.assignmentRole)).toEqual(['ADJUDICATOR'])
          const reasons=arbitration.data.independentReviews
          expect(reasons).toHaveLength(2)
          for (const reason of reasons) {
            expect(Object.keys(reason).sort()).toEqual(['dimensions','evidenceSummary'])
            expect(reason.evidenceSummary).toBe(summary)
            for (const id of dimIds) expect(reason.dimensions[id]).toEqual({comment:summary,evidenceSpans:[span],nullReason:null})
          }
          for(const ref of [first.id,second.id,seat1.id,seat2.id,author.id,person.person.id,unit]) expect(JSON.stringify(reasons).includes(ref)).toBe(false)
          expect((await get(work,first.headers)).data.independentReviews).toBeUndefined()
          expect((await save(judge.id,draftFor(dimIds.map(()=>1)),second.headers)).status).toBe(403)
          const ruling={...draftFor(dimIds.map(()=>1)),comment:'The independent adjudicator evaluated all dimensions against the sealed evidence.'}
          expect((await save(judge.id,ruling,third.headers)).data.revision).toBe(2)
          expect((await submit(judge.id,2,third.headers)).data).toEqual({ratingId:judge.id,revision:3,state:'FINAL'})
          const final=await db.teacherArtifactRatingResult.findFirstOrThrow({where:{artifactId:id,state:'FINAL'}})
          const result=decryptField<{inputs:unknown[];facts:{earned:number;final:number[];adjudicated:boolean}}>(final.factsCipher)
          expect(result.inputs).toHaveLength(3)
          expect(result.facts).toMatchObject({earned:4,final:[1,1,1,1],adjudicated:true})
          ratingIds.push(judge.id);resultIds.push(final.id)
        } else {
          expect(arbitration.status).toBe(403)
          expect((await save(judge.id,draftFor(firstScores),third.headers)).status).toBe(403)
        }
        ratingIds.push(seat1.id,seat2.id)
        resultIds.push(...results.map(r=>r.id))
        if (itemId==='A-T01') {
          let queued:ReturnType<typeof get>|undefined
          try {
            await db.$transaction(async tx=>{
              const [blocker]=await tx.$queryRaw<{pid:number}[]>`SELECT pg_backend_pid() AS pid FROM survey_participants WHERE id=${person.person.id} FOR UPDATE`
              queued=get(work,first.headers)
              await waitForWaiter(tx,blocker.pid)
              const rotated=await tx.user.update({where:{id:first.id},data:{tokenVersion:{increment:1}}})
              first.headers=first.session(rotated.tokenVersion)
            })
          } finally {if(queued) expect((await queued).status).toBe(403)}
          expect((await get(work,first.headers)).status).toBe(200)
        }
        await db.teacherArtifactRatingAssignment.update({where:{id:seat1.id},data:{revokedAt:new Date()}})
        expect((await get(work,first.headers)).status).toBe(403)
        expect((await get(record,first.headers)).status).toBe(403)
        expect((await get('/rating-queue?cursor='+seat1.id,first.headers)).status).toBe(403)
        expect((await get(record,second.headers)).status).toBe(200)
      }
      expect((await post('/enrollments/'+person.id+'/withdraw',{scope:'DELETE_IDENTIFIABLE',expectedRevision:1},randomUUID(),person.headers)).status).toBe(202)
      expect(await db.teacherArtifactRatingAssignment.count({where:{actorUserId:second.id}})).toBe(0)
      expect(await db.teacherArtifactRating.count({where:{id:{in:ratingIds}}})).toBe(0)
      expect(await db.teacherArtifactRatingResult.count({where:{id:{in:resultIds}}})).toBe(0)
      expect((await get('/rating-queue',second.headers)).status).toBe(403)
    } finally {release=undefined}
  },90000)

  it.skipIf(!process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT)('serializes simultaneous rating submissions and distinguishes a justified zero from an empty interview',async()=>{
    const root=process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT!
    try {
      release={publication:loadPublicationCatalog(root,'A'),delivery:loadPracticeCatalog(root,'A')}
      const {path}=await activeTeacherStudy({...draft,scenario:'A',selectedModules:[...new Set([...release.publication.required,'A-INTERVIEW'])]})
      const person=await enrollVisit(path),author=await staffAuthor(),reviewers=[await staffAuthor(),await staffAuthor()]
      const visit=await post('/enrollments/'+person.id+'/attempts',{wave:'SINGLE',resume:true},randomUUID(),person.headers)
      const attemptId=visit.data.attemptId
      const from=new Date(Date.now()-86400000).toISOString(),until=new Date(Date.now()+86400000).toISOString()
      for (const itemId of ['A-I02','A-I03','A-I04']) {
        const blank=itemId==='A-I02',dispute=itemId==='A-I04',unit=randomUUID(),material=release.delivery.humanMaterials!.find(m=>m.itemId===itemId)!
        await db.teacherEvidenceAuthorAssignment.create({data:{id:randomUUID(),teacherAttemptId:attemptId,actorUserId:author.id,itemId,
          sourceType:material.sourceType,observationUnitId:unit,seat:'HOST',contentHash:material.contentHash,authorityRef:'Synthetic host',validFrom:from,validUntil:until}})
        const draft=await post('/attempts/'+attemptId+'/evidence-artifacts',{itemId,sourceType:material.sourceType,observationUnitId:unit,
          observedAt:from,durationMinutes:10,expectedRevision:0,fields:[
            {fieldId:'answerEvidence',text:blank?'':'Synthetic response lacks the target behavior.'},{fieldId:'probeEvidence',text:''},
            {fieldId:'administrationNotes',text:'Synthetic note outside the scorable response.'}]},randomUUID(),author.headers)
        const artifactId=draft.data.artifactId
        const sealed=await post('/evidence-artifacts/'+artifactId+'/seal',{expectedRevision:1,faithfulAndDeidentified:true},randomUUID(),author.headers)
        expect(sealed.status).toBe(200)
        const seats=[randomUUID(),randomUUID()],submitVersions=[2,2]
        for(const [i,id] of seats.entries()){
          await db.teacherArtifactRatingAssignment.create({data:{id,artifactId,actorUserId:reviewers[i].id,seat:i===0?'FIRST':'SECOND',
            authorityRef:'Synthetic rating assignment',sourceHash:sealed.data.sourceHash,validFrom:from,validUntil:until}})
          const work=(await (await fetch(origin+'/ratings/'+id+'/work',{headers:reviewers[i].headers})).json()).data
          const dimensions:string[]=work.material.rubric.map((d:{dimensionId:string})=>d.dimensionId)
          const map=(v:number|string|null)=>Object.fromEntries(dimensions.map(d=>[d,v]))
          const zero={dimensionScores:map(0),evidenceSpans:[],comment:'ABSENT_EVIDENCE: The synthetic response lacks the specified behavior.',
            revision:1,responseSnapshotHash:work.item.responseSnapshotHash}
          const save=(body:unknown)=>post('/ratings/'+id+'/draft',body,randomUUID(),reviewers[i].headers,'PUT')
          if(blank) {
            expect((await save(zero)).status).toBe(422)
            expect((await save({...zero,dimensionScores:map(null),dimensionNullReasons:map('TECHNICAL_FAILURE'),comment:'Synthetic explanation of missing evidence.'})).status).toBe(422)
            expect((await save({...zero,dimensionScores:map(null),dimensionNullReasons:map('NO_RESPONSE'),comment:'No scorable response was recorded for this interview.'})).status).toBe(200)
          } else {
            expect((await save({...zero,comment:'An unsupported numeric zero.'})).status).toBe(422)
            expect((await save(zero)).status).toBe(200)
            if(dispute && i===1){
              const missing=dimensions[dimensions.length-1]
              expect((await save({...zero,revision:2,dimensionScores:{[missing]:null},dimensionNullReasons:{[missing]:'INSUFFICIENT_EVIDENCE'},
                comment:'The second reviewer could not judge this dimension from the interview.'})).status).toBe(200)
              submitVersions[i]=3
            }
          }
        }
        const completed=await Promise.all(seats.map((id,i)=>post('/ratings/'+id+'/submit',{expectedRevision:submitVersions[i]},randomUUID(),reviewers[i].headers)))
        expect(completed.map(r=>r.status)).toEqual([200,200])
        expect(completed.map(r=>r.data.state).sort()).toEqual(blank?['RATING_PENDING','RATING_PENDING']:[dispute?'ADJUDICATION_PENDING':'FINAL','RATING_PENDING'])
        const snapshots=await db.teacherArtifactRatingResult.findMany({where:{artifactId},orderBy:{computedAt:'asc'}})
        expect(snapshots).toHaveLength(2)
        const {decryptField}=await import('../../utils/encryption')
        const last=decryptField<{inputs:unknown[];facts:{earned:number|null;observedMax:number|null;reason:string|null}}>(snapshots[1].factsCipher)
        expect(last.inputs).toHaveLength(2)
        expect(last.facts).toMatchObject(blank?{earned:null,observedMax:null,reason:'INSUFFICIENT_RATING'}:
          dispute?{earned:null,observedMax:null,reason:'RATER_MISSINGNESS_DISAGREEMENT'}:{earned:0,observedMax:9,reason:null})
        if(dispute){
          const judge=await staffAuthor(),id=randomUUID()
          await db.teacherArtifactRatingAssignment.create({data:{id,artifactId,actorUserId:judge.id,seat:'ADJUDICATOR',
            authorityRef:'Synthetic adjudicator',sourceHash:sealed.data.sourceHash,validFrom:from,validUntil:until}})
          const page=await (await fetch(origin+'/ratings/'+id+'/work',{headers:judge.headers})).json()
          const dims:string[]=page.data.material.rubric.map((d:{dimensionId:string})=>d.dimensionId)
          const missing=dims[dims.length-1]
          const save=(data:unknown)=>post('/ratings/'+id+'/draft',data,randomUUID(),judge.headers,'PUT')
          const zero={revision:1,dimensionScores:Object.fromEntries(dims.map(d=>[d,0])),responseSnapshotHash:page.data.item.responseSnapshotHash,
            evidenceSpans:[],comment:'ABSENT_EVIDENCE: The required behavior does not appear in the submitted response.'}
          expect((await save(zero)).status).toBe(200)
          expect((await save({...zero,revision:2,dimensionScores:{[missing]:null},dimensionNullReasons:{[missing]:'INSUFFICIENT_EVIDENCE'},
            comment:'The adjudicator has yet to resolve this dimension.'})).status).toBe(200)
          expect((await post('/ratings/'+id+'/submit',{expectedRevision:3},randomUUID(),judge.headers)).status).toBe(422)
          expect(await db.teacherArtifactRatingResult.count({where:{artifactId,state:'FINAL'}})).toBe(0)
          expect((await save({...zero,revision:3,dimensionScores:{[missing]:0}})).status).toBe(200)
          expect((await post('/ratings/'+id+'/submit',{expectedRevision:4},randomUUID(),judge.headers)).data.state).toBe('FINAL')
        }
      }
    } finally {release=undefined}
  },90000)

  it.skipIf(!process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT)('reopens only assigned frozen ratings and supersedes exactly the results that used them',async()=>{
    const root=process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT!
    try {
      release={publication:loadPublicationCatalog(root,'A'),delivery:loadPracticeCatalog(root,'A')}
      const {path}=await activeTeacherStudy({...draft,scenario:'A',selectedModules:[...new Set([...release.publication.required,'A-INTERVIEW'])]})
      const person=await enrollVisit(path),host=await staffAuthor(),supervisor=await staffAuthor()
      const reviewers=[await staffAuthor(),await staffAuthor(),await staffAuthor()]
      const visit=await post('/enrollments/'+person.id+'/attempts',{wave:'SINGLE',resume:true},randomUUID(),person.headers)
      const attemptId=visit.data.attemptId,itemId='A-I05',unit=randomUUID()
      const material=release.delivery.humanMaterials!.find(m=>m.itemId===itemId)!
      const window={validFrom:new Date(Date.now()-86400000),validUntil:new Date(Date.now()+86400000)}
      await db.teacherEvidenceAuthorAssignment.create({data:{id:randomUUID(),teacherAttemptId:attemptId,actorUserId:host.id,itemId,
        sourceType:material.sourceType,observationUnitId:unit,seat:'HOST',contentHash:material.contentHash,authorityRef:'Synthetic host',...window}})
      const raw='Synthetic teaching evidence.'
      const hostDraft=await post('/attempts/'+attemptId+'/evidence-artifacts',{itemId,sourceType:material.sourceType,observationUnitId:unit,
        observedAt:window.validFrom.toISOString(),durationMinutes:15,expectedRevision:0,fields:[
          {fieldId:'answerEvidence',text:raw},{fieldId:'probeEvidence',text:''},{fieldId:'administrationNotes',text:'Synthetic timing.'}]},randomUUID(),host.headers)
      const artifactId=hostDraft.data.artifactId
      const sealed=await post('/evidence-artifacts/'+artifactId+'/seal',{expectedRevision:1,faithfulAndDeidentified:true},randomUUID(),host.headers)
      const base={artifactId,sourceHash:sealed.data.sourceHash,authorityRef:'Synthetic rating authority',...window}
      const ids=[randomUUID(),randomUUID(),randomUUID()],roles=['FIRST','SECOND','ADJUDICATOR']
      for(const [i,id] of ids.entries()) await db.teacherArtifactRatingAssignment.create({data:{...base,id,actorUserId:reviewers[i].id,seat:roles[i]}})
      const grant={...base,id:randomUUID(),actorUserId:supervisor.id}
      await expect(runtime.teacherArtifactRatingSupervisor.create({data:grant})).rejects.toThrow()
      await db.teacherArtifactRatingSupervisor.create({data:grant})
      const get=async(p:string,headers:Record<string,string>)=>{const r=await fetch(origin+p,{headers});return {status:r.status,...await r.json()}}
      const work=(i:number,id=ids[i])=>get('/ratings/'+id+'/work',reviewers[i].headers)
      const supervision=()=>get('/rating-supervision',supervisor.headers)
      expect((await supervision()).data.items[0]).toEqual({assignmentId:grant.id,itemId,ratings:[]})
      expect((await get('/rating-supervision',reviewers[0].headers)).status).toBe(403)
      expect((await get('/ratings/'+ids[0]+'/work',supervisor.headers)).status).toBe(403)
      const sent=new Map<string,{draftBody:unknown;draftKey:string;submitKey:string;submitRevision:number}>()
      const grade=async(i:number,score:number,id=ids[i])=>{
        const page=await work(i,id)
        expect(page.status,page.error?.code).toBe(200)
        const values=Object.fromEntries(page.data.material.rubric.map((d:{dimensionId:string})=>[d.dimensionId,score]))
        const marks={dimensionScores:values,revision:page.revision,responseSnapshotHash:page.data.item.responseSnapshotHash,
          evidenceSpans:[{sourceKind:'EVIDENCE_ARTIFACT',sourceRef:artifactId,fieldId:'answerEvidence',start:0,end:raw.length,quote:raw}],
          comment:'The synthetic reviewer checked the original teaching evidence.'}
        const draftKey=randomUUID(),submitKey=randomUUID()
        const saved=await post('/ratings/'+id+'/draft',marks,draftKey,reviewers[i].headers,'PUT')
        expect(saved.status,saved.error?.code).toBe(200)
        sent.set(id,{draftBody:marks,draftKey,submitKey,submitRevision:saved.revision})
        return post('/ratings/'+id+'/submit',{expectedRevision:saved.revision},submitKey,reviewers[i].headers)
      }
      const reopen=(id:string,revision:number,key=randomUUID(),headers:Record<string,string>=supervisor.headers,reason='Synthetic correction of an evidence interpretation.')=>
        post('/ratings/'+id+'/reopen',{reason,expectedRevision:revision},key,headers)
      const one=await grade(0,1),two=await grade(1,3),three=await grade(2,2)
      expect([one.data.state,two.data.state,three.data.state]).toEqual(['RATING_PENDING','ADJUDICATION_PENDING','FINAL'])
      const snapshots=await db.teacherArtifactRatingResult.findMany({where:{artifactId},orderBy:{computedAt:'asc'}})
      const initialThird=await db.teacherArtifactRating.findUniqueOrThrow({where:{id:ids[2]}})
      expect((await supervision()).data.items[0].ratings).toHaveLength(3)
      expect((await reopen(ids[2],three.revision,randomUUID(),reviewers[2].headers)).status).toBe(403)
      expect((await reopen(ids[2],three.revision,randomUUID(),{Cookie:cookie})).status).toBe(403)
      expect((await reopen(ids[2],three.revision,randomUUID(),{...supervisor.headers,'X-Survey-Project-Id':randomUUID()})).status).toBe(403)
      expect((await reopen(ids[2],three.revision,randomUUID(),supervisor.headers,'   ')).status).toBe(422)
      expect((await reopen(ids[2],three.revision-1)).error.code).toBe('REVISION_CONFLICT')
      const key=randomUUID()
      const both=await Promise.all([reopen(ids[2],three.revision,key),reopen(ids[2],three.revision,key)])
      expect(both.map(r=>r.status)).toEqual([201,201])
      expect(both[0].data).toEqual(both[1].data)
      const newJudge=both[0].data.ratingId
      expect(both[0].data).toEqual({ratingId:newJudge,revision:three.revision+1,supersedesId:ids[2],affectedReportState:'SUPERSEDED'})
      expect((await reopen(ids[2],three.revision,key,supervisor.headers,'A different reason.')).error.code).toBe('IDEMPOTENCY_CONFLICT')
      expect((await reopen(ids[2],three.revision)).error.code).toBe('RATING_SUPERSEDED')
      expect((await work(2)).error.code).toBe('RATING_SUPERSEDED')
      const past=sent.get(ids[2])!
      const replayThird=()=>post('/ratings/'+ids[2]+'/submit',{expectedRevision:past.submitRevision},past.submitKey,reviewers[2].headers)
      expect((await replayThird()).data).toEqual(three.data)
      expect((await post('/ratings/'+ids[2]+'/draft',past.draftBody,past.draftKey,reviewers[2].headers,'PUT')).data).toEqual({
        ratingId:ids[2],revision:past.submitRevision,state:'DRAFT'})
      expect((await post('/ratings/'+ids[2]+'/draft',past.draftBody,randomUUID(),reviewers[2].headers,'PUT')).error.code).toBe('RATING_SUPERSEDED')
      expect((await get('/rating-queue',reviewers[2].headers)).data.items[0].ratingId).toBe(newJudge)
      expect((await work(2,newJudge)).data.ownRating.state).toBe('DRAFT')
      const old=await db.teacherArtifactRating.findUniqueOrThrow({where:{id:ids[2]}})
      expect(old).toEqual(initialThird)
      const links=()=>db.teacherArtifactResultSupersession.findMany({where:{result:{artifactId}},select:{resultId:true}})
      expect(await links()).toEqual([{resultId:snapshots[2].id}])
      const newRuling=await grade(2,1,newJudge)
      expect(newRuling.data.state).toBe('FINAL')
      const pendingJudge=await reopen(newJudge,newRuling.revision)
      expect(pendingJudge.status).toBe(201)
      const oldDraft=await db.teacherArtifactRating.findUniqueOrThrow({where:{id:pendingJudge.data.ratingId}})
      expect(oldDraft.state).toBe('DRAFT')
      const revised=await reopen(ids[1],two.revision)
      expect(revised.status,revised.error?.code).toBe(201)
      const newSecond=revised.data.ratingId
      await expect(runtime.teacherArtifactRating.update({where:{id:oldDraft.id},data:{revision:{increment:1}}})).rejects.toThrow()
      expect(await db.teacherArtifactRating.findUniqueOrThrow({where:{id:oldDraft.id}})).toEqual(oldDraft)
      expect((await replayThird()).data).toEqual(three.data)
      expect((await work(1)).error.code).toBe('RATING_SUPERSEDED')
      expect((await work(2,newJudge)).error.code).toBe('RATING_SUPERSEDED')
      expect((await get('/rating-queue',reviewers[2].headers)).status).toBe(403)
      expect((await links()).map(r=>r.resultId)).not.toContain(snapshots[0].id)
      expect(await db.teacherArtifactRatingResult.count({where:{artifactId,state:'FINAL',supersessions:{none:{}}}})).toBe(0)
      const resubmitted=await grade(1,1,newSecond)
      expect(resubmitted.data.state).toBe('FINAL')
      expect(await db.teacherArtifactRatingResult.count({where:{artifactId,state:'FINAL',supersessions:{none:{}}}})).toBe(1)
      expect((await get('/rating-queue',reviewers[2].headers)).status).toBe(403)
      const audit=await db.teacherArtifactRatingCorrection.findMany({where:{supervisorId:grant.id}})
      expect(audit).toHaveLength(3)
      await db.teacherArtifactRatingAssignment.update({where:{id:ids[2]},data:{revokedAt:new Date()}})
      expect((await replayThird()).status).toBe(403)
      expect(audit.every(a=>!a.reasonCipher.includes('Synthetic'))).toBe(true)
      await expect(db.teacherArtifactRatingSupervisor.delete({where:{id:grant.id}})).rejects.toThrow()
      await expect(db.teacherArtifactRatingAssignment.delete({where:{id:ids[1]}})).rejects.toThrow()
      await db.teacherArtifactRatingSupervisor.update({where:{id:grant.id},data:{revokedAt:new Date()}})
      expect((await reopen(ids[2],three.revision,key)).status).toBe(403)
      const erased=await post('/enrollments/'+person.id+'/withdraw',{scope:'DELETE_IDENTIFIABLE',expectedRevision:1},randomUUID(),person.headers)
      expect(erased.status,erased.error?.code).toBe(202)
      expect(await db.teacherArtifactRatingCorrection.count({where:{id:{in:audit.map(a=>a.id)}}})).toBe(0)
      expect(await db.teacherArtifactResultSupersession.count({where:{correctionId:{in:audit.map(a=>a.id)}}})).toBe(0)
      expect(await db.teacherArtifactRating.count({where:{assignmentId:{in:ids}}})).toBe(0)
      expect(await db.teacherStudyCommand.count({where:{actorId:supervisor.id}})).toBe(0)
    } finally {release=undefined}
  },90000)

  it.skipIf(!process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT)('requires the named teacher’s current per-observation mentor consent, including on retries',async()=>{
    const root=process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT!
    const enabled=process.env.SURVEY_PUBLICATION_ENABLED
    try {
      release={publication:loadPublicationCatalog(root,'C'),delivery:loadPracticeCatalog(root,'C')}
      const date=(days:number)=>new Date(Date.now()-days*86400000).toISOString()
      await db.teacherProjectScope.update({where:{projectId},data:{cohortPlan:[{...schedule,plannedStart:date(22),plannedEnd:date(21),actualStart:date(22),actualEnd:date(21)}]}})
      const {path,studyId}=await activeTeacherStudy({...draft,scenario:'C',selectedModules:[...new Set([...release.publication.required,'C-PRACTICE'])]})
      const teacher=await enrollVisit(path,'east'),other=await enrollVisit(path,'east')
      const visit=await post('/enrollments/'+teacher.id+'/attempts',{wave:'T2',resume:true},randomUUID(),teacher.headers)
      expect(visit.status).toBe(200)
      const attemptId=visit.data.attemptId,base='/attempts/'+attemptId
      const list=base+'/mentor-observation-requests',records=base+'/evidence-artifacts'
      const mentor=await staffAuthor(),peer=await staffAuthor()
      const itemId='C-PRACTICE-MENTOR',sourceType='PRACTICE_MENTOR'
      const material=release.delivery.humanMaterials!.find(m=>m.itemId===itemId)!
      const unit=randomUUID(),id=randomUUID()
      const grant={id,teacherAttemptId:attemptId,actorUserId:mentor.id,observationUnitId:unit,itemId,sourceType,
        seat:'COACH',mentorLabel:'合成导师甲',contentHash:material.contentHash,authorityRef:'synthetic assignment',validFrom:date(1),validUntil:date(-1)}
      await db.teacherEvidenceAuthorAssignment.create({data:grant})
      await expect(db.teacherEvidenceAuthorAssignment.update({where:{id},data:{mentorLabel:'Changed'}})).rejects.toThrow()
      const get=async(url:string,headers:Record<string,string>)=>{
        const result=await fetch(origin+url,{headers})
        return {status:result.status,...await result.json()}
      }
      const decide=(allowObservation:boolean,expectedRevision:number,key=randomUUID(),headers:Record<string,string>=teacher.headers)=>
        post(list+'/'+id,{allowObservation,expectedRevision},key,headers,'PUT')
      const form='/evidence-assignments/'+id,scope='AUTHOR_MENTOR_OBSERVATION'
      expect((await get(list,teacher.headers)).data).toEqual({scope,nextCursor:null,items:[
        {assignmentId:id,observationUnitId:unit,mentorLabel:grant.mentorLabel,allowed:false,revision:0,canAllow:true}]})
      expect((await get(list,other.headers)).status).toBe(403)
      expect((await get(list,mentor.headers)).status).toBe(403)
      expect((await decide(true,0,randomUUID(),other.headers)).status).toBe(403)
      expect((await decide(true,0,randomUUID(),mentor.headers)).status).toBe(403)
      expect((await post(list+'/'+id,{allowObservation:true,expectedRevision:0,shareReport:true},randomUUID(),teacher.headers,'PUT')).status).toBe(422)
      const body={itemId,sourceType,observationUnitId:unit,observedAt:date(1),durationMinutes:20,expectedRevision:0,
        fields:[{fieldId:'context',text:'Synthetic lesson observation'}]}
      const staffKey=randomUUID()
      expect((await get('/evidence-assignments',mentor.headers)).data.items).toEqual([])
      expect((await get(form,mentor.headers)).status).toBe(403)
      expect((await post(records,body,staffKey,mentor.headers)).status).toBe(403)
      const refusal=await decide(false,0)
      expect(refusal.data).toEqual({assignmentId:id,scope,allowed:false})
      expect((await get(form,mentor.headers)).status).toBe(403)
      const firstKey=randomUUID()
      const both=await Promise.all([decide(true,1,firstKey),decide(true,1,firstKey)])
      expect(both.map(r=>r.status)).toEqual([200,200])
      expect(both[0].data).toEqual({assignmentId:id,scope,allowed:true})
      expect(both[0].revision).toBe(2)
      expect((await decide(false,2,firstKey)).error.code).toBe('IDEMPOTENCY_CONFLICT')
      expect((await decide(false,1)).error.code).toBe('REVISION_CONFLICT')
      expect((await get(form,peer.headers)).status).toBe(403)
      expect((await get(form,mentor.headers)).data.dimensions).toHaveLength(4)
      const created=await post(records,body,staffKey,mentor.headers)
      expect(created.status,created.error?.code).toBe(201)
      const record='/evidence-artifacts/'+created.data.artifactId
      expect((await get(record,teacher.headers)).status).toBe(403)
      const artifact=await db.teacherEvidenceArtifact.findUniqueOrThrow({where:{id:created.data.artifactId}})
      const decision=await db.teacherMentorObservationDecision.findUniqueOrThrow({where:{assignmentId_revision:{assignmentId:id,revision:2}}})
      expect(artifact.mentorConsentId).toBe(decision.id)
      // Hold the same subject lock used by both HTTP endpoints, enqueue the revocation, then request the old record.
      let revoking:ReturnType<typeof decide>|undefined
      let reading:ReturnType<typeof get>|undefined
      try {
        await db.$transaction(async tx=>{
          const [blocker]=await tx.$queryRaw<{pid:number}[]>`SELECT pg_backend_pid() AS pid FROM survey_participants WHERE id=${teacher.person.id} FOR UPDATE`
          revoking=decide(false,2)
          await waitForWaiter(tx,blocker.pid)
          reading=get(record,mentor.headers)
        })
      } finally {
        if (revoking) expect((await revoking).data.allowed).toBe(false)
        if (reading) expect((await reading).status).toBe(403)
      }
      expect((await decide(true,1,firstKey)).error.code).toBe('REVISION_CONFLICT')
      expect((await get('/evidence-assignments',mentor.headers)).data.items).toEqual([])
      expect((await get(record,mentor.headers)).status).toBe(403)
      expect((await post(record+'/seal',{faithfulAndDeidentified:true,expectedRevision:1},randomUUID(),mentor.headers)).status).toBe(403)
      expect((await post(records,body,staffKey,mentor.headers)).status).toBe(403)
      expect((await decide(true,3)).revision).toBe(4)
      expect((await get(record,mentor.headers)).data).toEqual(created.data)
      expect((await post(records,body,staffKey,mentor.headers)).error.code).toBe('IDEMPOTENCY_CONFLICT')
      const screen=await get(form,mentor.headers)
      const fields=[...body.fields,{fieldId:'lessonPseudonym',text:'Synthetic lesson'},
        ...screen.data.dimensions.map((d:{fields:{opportunityStatus:string}})=>({fieldId:d.fields.opportunityStatus,text:'NOT_OBSERVABLE'}))]
      const updated=await post(records,{...body,expectedRevision:1,fields},randomUUID(),mentor.headers)
      expect(updated.data.revision).toBe(2)
      expect((await post(record+'/seal',{faithfulAndDeidentified:true,expectedRevision:2},randomUUID(),mentor.headers)).data.state).toBe('SEALED')
      const stopped=await post('/enrollments/'+teacher.id+'/withdraw',{scope:'STOP_FUTURE',expectedRevision:1},randomUUID(),teacher.headers)
      expect(stopped.status).toBe(202)
      await db.teacherEvidenceAuthorAssignment.update({where:{id},data:{revokedAt:new Date()}})
      process.env.SURVEY_PUBLICATION_ENABLED='false'
      expect((await get(list,teacher.headers)).data.items[0]).toMatchObject({allowed:true,canAllow:false,revision:4})
      expect((await decide(true,4)).status).toBe(404)
      // A revoked Survey credential retains withdrawal authority, but no access to mentor names or past decisions.
      await db.surveyParticipant.update({where:{id:teacher.person.id},data:{credentialRevokedAt:new Date()}})
      expect((await get(list,teacher.headers)).status).toBe(403)
      await db.surveyParticipant.update({where:{id:teacher.person.id},data:{status:'REVOKED'}})
      expect((await get(list,teacher.headers)).status).toBe(403)
      expect((await decide(false,4)).revision).toBe(5)
      expect((await get(list,teacher.headers)).status).toBe(403)
      expect((await post('/enrollments/'+teacher.id+'/withdraw',{scope:'DELETE_IDENTIFIABLE',expectedRevision:2},randomUUID(),teacher.headers)).status).toBe(202)
      expect(await db.teacherMentorObservationDecision.count({where:{assignmentId:id}})).toBe(0)
      expect(await db.teacherEvidenceArtifact.count({where:{teacherAttemptId:attemptId}})).toBe(0)
      expect(await db.teacherStudyCommand.count({where:{studyId,actorId:{in:[mentor.id,'survey-participant:'+teacher.person.id]}}})).toBe(0)
      expect((await get(list,teacher.headers)).status).toBe(403)
    } finally {
      release=undefined
      if (enabled===undefined) delete process.env.SURVEY_PUBLICATION_ENABLED
      else process.env.SURVEY_PUBLICATION_ENABLED=enabled
    }
  },90000)

  it.skipIf(!process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT)('creates updates and seals only the participant’s own C self observation',async()=>{
    const root=process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT!
    try {
      release={publication:loadPublicationCatalog(root,'C'),delivery:loadPracticeCatalog(root,'C')}
      const date=(days:number)=>new Date(Date.now()-days*86400000).toISOString()
      await db.teacherProjectScope.update({where:{projectId},data:{cohortPlan:[{...schedule,plannedStart:date(22),plannedEnd:date(21),actualStart:date(22),actualEnd:date(21)}]}})
      const {path,studyId}=await activeTeacherStudy({...draft,scenario:'C',selectedModules:[...new Set([...release.publication.required,'C-PRACTICE'])]})
      const actor=await enrollVisit(path,'east'),other=await enrollVisit(path,'east')
      const begin=(wave:string)=>post('/enrollments/'+actor.id+'/attempts',{wave,resume:true},randomUUID(),actor.headers)
      const early=await begin('T1')
      expect(early.status).toBe(200)
      expect((await fetch(origin+'/attempts/'+early.data.attemptId+'/modules/C-PRACTICE/self-observation',{headers:actor.headers})).status).toBe(403)
      const visit=await begin('T2')
      expect(visit.status).toBe(200)
      const attemptId=visit.data.attemptId, endpoint='/attempts/'+attemptId+'/evidence-artifacts'
      const observationUnitId=randomUUID(), key=randomUUID()
      const payload={itemId:'C-PRACTICE-SELF',sourceType:'PRACTICE_SELF',observationUnitId,observedAt:date(1),durationMinutes:24,
        expectedRevision:0,fields:[{fieldId:'context',text:'Synthetic\u{1F4DA} observation\r\nContext'}]}
      expect((await post(endpoint,{...payload,sourceType:'PRACTICE_OBSERVER'},randomUUID(),actor.headers)).status).toBe(403)
      expect((await post(endpoint,{...payload,authorRef:other.person.id},randomUUID(),actor.headers)).status).toBe(422)
      expect((await post(endpoint,payload,randomUUID(),other.headers)).status).toBe(403)
      expect((await post(endpoint,payload)).status).toBe(403)
      const created=await Promise.all([post(endpoint,payload,key,actor.headers),post(endpoint,payload,key,actor.headers)])
      expect(created.map(r=>r.status)).toEqual([201,201])
      const first=created[0].data
      expect(created[1].data).toEqual(first)
      expect(first).toMatchObject({fields:payload.fields,state:'DRAFT',revision:1})
      const artifact='/evidence-artifacts/'+first.artifactId
      const read=(headers:Record<string,string>)=>fetch(origin+artifact,{headers})
      const seal=(revision:number,key=randomUUID())=>post(artifact+'/seal',{expectedRevision:revision,faithfulAndDeidentified:true},key,actor.headers)
      expect((await read(other.headers)).status).toBe(403)
      expect((await seal(1)).status).toBe(422)
      expect((await post(endpoint,{...payload,durationMinutes:2},key,actor.headers)).error.code).toBe('IDEMPOTENCY_CONFLICT')
      const formUrl=origin+'/attempts/'+attemptId+'/modules/C-PRACTICE/self-observation'
      expect((await fetch(formUrl,{headers:other.headers})).status).toBe(403)
      const form=(await (await fetch(formUrl,{headers:actor.headers})).json()).data
      expect(form).toMatchObject({sourceType:'PRACTICE_SELF',nextCursor:null,observations:[{
        artifactId:first.artifactId,observationUnitId,state:'DRAFT',observedAt:payload.observedAt,durationMinutes:24}]})
      expect(form.dimensions).toHaveLength(4)
      expect(JSON.stringify(form)).not.toContain('PRACTICE_MENTOR')
      const dimensions:string[]=form.dimensions.map((d:{dimensionId:string})=>d.dimensionId)
      const receipts=await (await fetch(origin+'/attempts/'+attemptId+'/receipts',{headers:actor.headers})).json()
      const parent=await post('/attempts/'+attemptId+'/finalize',{expectedRevision:receipts.revision,receiptRefs:receipts.data.receiptRefs,finalizeIncomplete:true},randomUUID(),actor.headers)
      expect(parent.status).toBe(202)
      const snapshot=await db.teacherReportJob.findUniqueOrThrow({where:{id:parent.data.reportJobId}})
      const fields=[...payload.fields,{fieldId:'lessonPseudonym',text:'synthetic lesson'},...dimensions.flatMap((d,i)=>[
        {fieldId:d+'.opportunityStatus',text:i===0?'OBSERVABLE':'NOT_OBSERVABLE'},
        {fieldId:d+'.proposedAnchor',text:i===0?'0':''},{fieldId:d+'.evidenceText',text:i===0?'Synthetic literal text':''},
        {fieldId:d+'.nextStep',text:'Synthetic next step'}])]
      const full={...payload,fields,expectedRevision:1}
      expect((await post(endpoint,{...full,fields:[...fields,fields[0]]},randomUUID(),actor.headers)).status).toBe(422)
      expect((await post(endpoint,{...full,fields:fields.map(f=>f.fieldId===dimensions[1]+'.proposedAnchor'?{...f,text:'0'}:f)},randomUUID(),actor.headers)).status).toBe(422)
      const planned=await post(endpoint,{...full,observationUnitId:randomUUID(),observedAt:date(-1),expectedRevision:0},randomUUID(),actor.headers)
      expect(planned.status).toBe(201)
      expect((await post('/evidence-artifacts/'+planned.data.artifactId+'/seal',{expectedRevision:1,faithfulAndDeidentified:true},randomUUID(),actor.headers)).status).toBe(422)
      const instant='2026-01-01T00:00:00.123456Z'
      const observed='2026-01-01T08:00:00.1234559+08:00'
      const precision=await post(endpoint,{...full,observationUnitId:randomUUID(),observedAt:observed,expectedRevision:0},randomUUID(),actor.headers)
      const {sealTeacherObservation}=await import('../../modules/teacher-assessment/evidence-record')
      await expect(runtime.$transaction(tx=>sealTeacherObservation(tx,precision.data.artifactId,1,observed,'2026-01-01T00:00:00.123455Z'))).rejects.toMatchObject({code:'INVALID_INPUT'})
      await runtime.$transaction(tx=>sealTeacherObservation(tx,precision.data.artifactId,1,observed,instant))
      const [auditClock]=await db.$queryRaw<{at:string}[]>`SELECT to_char(sealed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at
        FROM teacher_evidence_artifacts WHERE id=${precision.data.artifactId}::uuid`
      expect(auditClock.at).toBe(instant)
      const updated=await post(endpoint,full,randomUUID(),actor.headers)
      expect(updated.data).toMatchObject({state:'DRAFT',revision:2,fields})
      expect(updated.data.sourceHash).not.toBe(first.sourceHash)
      expect((await seal(1)).error).toMatchObject({code:'REVISION_CONFLICT',fieldErrors:[{currentRevision:2}]})
      expect((await post(artifact+'/seal',{expectedRevision:2,faithfulAndDeidentified:true},randomUUID(),{...actor.headers,'If-Match':'"1"'})).error)
        .toMatchObject({code:'REVISION_CONFLICT',fieldErrors:[{currentRevision:2}]})
      expect((await post(endpoint,{...full,expectedRevision:2},randomUUID(),{...actor.headers,'If-Match':'not-a-revision'})).status).toBe(422)
      expect((await post(artifact+'/seal',{expectedRevision:2,faithfulAndDeidentified:false},randomUUID(),actor.headers)).status).toBe(422)
      const sealKey=randomUUID(), confirmed=await seal(2,sealKey)
      expect(confirmed.data).toMatchObject({state:'SEALED',revision:3,sourceHash:updated.data.sourceHash})
      expect((await seal(2,sealKey)).data).toEqual(confirmed.data)
      expect((await (await read(actor.headers)).json()).data).toEqual(confirmed.data)
      expect((await post(endpoint,{...full,expectedRevision:3},randomUUID(),actor.headers)).error.code).toBe('STAGE_LOCKED')
      const stored=await db.teacherEvidenceArtifact.findUniqueOrThrow({where:{id:first.artifactId}})
      expect(stored.payloadCipher).not.toContain('Synthetic')
      const audit=await db.teacherStudyCommand.findUniqueOrThrow({where:{actorId_idempotencyKey:{actorId:stored.authorRef,idempotencyKey:key}}})
      expect(JSON.stringify(audit.result)).not.toContain('Synthetic')
      const {canonicalHash}=await import('../../modules/assessment-runtime/canonical')
      expect(stored.sourceHash).not.toBe(canonicalHash({artifactId:stored.id,attemptId,itemId:stored.itemId,sourceType:stored.sourceType,
        observationUnitId,authorRef:stored.authorRef,contentHash:stored.contentHash,payload:{observedAt:full.observedAt,durationMinutes:24,fields}}))
      const legacyPayloadHash=canonicalHash({operation:'create',target:{attemptId},input:payload})
      const {fingerprint,withdrawalKey}=await import('../../modules/teacher-assessment/withdrawal-index')
      const originalFingerprint=await db.$transaction(async tx=>fingerprint(await withdrawalKey(tx,projectId),'teacher-observation-command-v1',legacyPayloadHash))
      expect(audit.requestHash).not.toBe(legacyPayloadHash)
      expect(audit.requestHash).toBe(originalFingerprint)
      expect((await post(endpoint,payload,key,actor.headers)).data).toEqual(first)
      expect((await post(endpoint,payload,key,{...actor.headers,'If-Match':'"1"'})).error.code).toBe('IDEMPOTENCY_CONFLICT')
      await expect(db.teacherEvidenceArtifact.update({where:{id:first.artifactId},data:{revision:4}})).rejects.toThrow()
      expect(await db.teacherModuleReceipt.count({where:{teacherAttemptId:attemptId}})).toBe(0)
      expect((await db.teacherReportJob.findUniqueOrThrow({where:{id:parent.data.reportJobId}})).snapshotHash).toBe(snapshot.snapshotHash)
      await post('/enrollments/'+actor.id+'/withdraw',{scope:'STOP_FUTURE',expectedRevision:1},randomUUID(),actor.headers)
      expect((await read(actor.headers)).status).toBe(403)
      await post('/enrollments/'+actor.id+'/withdraw',{scope:'DELETE_IDENTIFIABLE',expectedRevision:2},randomUUID(),actor.headers)
      expect(await db.teacherEvidenceArtifact.findUnique({where:{id:first.artifactId}})).toBeNull()
      expect(await db.teacherStudyCommand.count({where:{actorId:stored.authorRef,studyId}})).toBe(0)
    } finally { release=undefined }
  },60000)

  it.skipIf(!process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT)('runs independent T1 lessons and unlocks only actually started cases at T2',async()=>{
    const root=process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT!
    try {
      release={publication:loadPublicationCatalog(root,'C'),delivery:loadPracticeCatalog(root,'C')}
      const date=(days:number)=>new Date(Date.now()-days*86400000).toISOString()
      await db.teacherProjectScope.update({where:{projectId},data:{cohortPlan:[{...schedule,plannedStart:date(22),plannedEnd:date(21),actualStart:date(22),actualEnd:date(21)}]}})
      const {path}=await activeTeacherStudy({...draft,scenario:'C',selectedModules:[...release.publication.required,'C-L01','C-L02']})
      const actor=await enrollVisit(path,'east'), other=await enrollVisit(path,'east'), prefix='/enrollments/'+actor.id
      const core=(wave:string)=>post(prefix+'/attempts',{wave,resume:true},randomUUID(),actor.headers)
      const appt=(caseId:string,wave:string,key=randomUUID())=>post(prefix+'/development-lessons/'+caseId+'/attempts',{wave,resume:true},key,actor.headers)
      const get=async(url:string,headers:Record<string,string>=actor.headers)=>{
        const r=await fetch(origin+url,{headers})
        expect(r.status,url).toBe(200)
        return {...await r.json(),presentation:r.headers.get('X-Teacher-Lesson-Delivery')}
      }
      const listed=async(wave:string)=>(await get(prefix+'/development-lessons?wave='+wave)).data.cases as {caseId:string;state:string;condition:string}[]
      const finalize=async(id:string,incomplete=false)=>{
        const url='/attempts/'+id,refs=await get(url+'/receipts')
        const end=await post(url+'/finalize',{expectedRevision:refs.revision,receiptRefs:refs.data.receiptRefs,finalizeIncomplete:incomplete},randomUUID(),actor.headers)
        expect(end.status,end.error?.code).toBe(202)
        return end.data.reportJobId as string
      }
      const [first,second]=await listed('T1')
      expect([first.state,second.state]).toEqual(['CORE_PENDING','CORE_PENDING'])
      const t1=await core('T1')
      expect(t1.data.modules.some((m:{moduleId:string})=>[first.caseId,second.caseId].includes(m.moduleId))).toBe(false)
      expect((await appt(first.caseId,'T1')).error.code).toBe('CORE_PENDING')
      await finalize(t1.data.attemptId,true)
      const t2=await core('T2')
      expect((await listed('T2')).map(r=>r.state)).toEqual(['UNASSIGNED','UNASSIGNED'])
      expect((await appt(second.caseId,'T1')).error.code).toBe('PRIOR_CASE_PENDING')
      const pair=await Promise.all([appt(first.caseId,'T1'),appt(first.caseId,'T1')])
      expect(pair.map(p=>p.status)).toEqual([200,200])
      const firstId=pair[0].data.attemptId
      expect(pair[1].data.attemptId).toBe(firstId)
      expect(firstId).not.toBe(t1.data.attemptId)
      expect((await core('T1')).data.attemptId).toBe(t1.data.attemptId)
      expect((await appt(first.caseId,'T2')).error.code).toBe('LESSON_UNASSIGNED')
      expect((await fetch(origin+prefix+'/development-lessons?wave=T1',{headers:other.headers})).status).toBe(403)
      expect((await fetch(origin+prefix+'/development-lessons?wave=T1',{headers:{Cookie:cookie}})).status).toBe(403)
      async function launch(id:string,caseId:string) {
        const url='/attempts/'+id+'/modules/'+caseId
        let page=await get(url+'/delivery')
        for (let n=0;n<25 && page.data.items[0].type!=='MODULE_INSTRUCTION';n++) {
          expect((await post(url+'/practice',{revision:page.revision,pageId:page.data.items[0].itemId,action:'CONFIRM_PAGE'},randomUUID(),actor.headers)).status).toBe(200)
          page=await get(url+'/delivery')
        }
        const child=await post(url+'/native/start',{revision:page.revision,pageId:caseId+'-ENTRY',instructionConfirm:'ACKNOWLEDGED'},randomUUID(),actor.headers)
        expect(child.status,child.error?.code).toBe(200)
        return {id:child.data.nativeAttemptId as string,url,headers:{...actor.headers,'X-Teacher-Launch-Context':child.data.launchContextToken},revision:1}
      }
      async function complete(child:Awaited<ReturnType<typeof launch>>,condition:string,wave:string,afterFirstPresentation?:()=>Promise<void>) {
        const send=async(nodeKey:string,action:string,fields:Record<string,unknown>={},status=200)=>{
          const result=await post(child.url+'/native/draft',{revision:child.revision,nodeKey,action,...fields},randomUUID(),child.headers,'PATCH')
          expect(result.status,result.error?.code??action).toBe(status)
          if (status===200) child.revision=result.data.nativeDraftRevision
        }
        let materialIndex=0,technical=false,observed=0
        for (let n=0;n<23;n++) {
          let page=await get(child.url+'/delivery')
          const item=page.data.items[0],node=item.itemId
          if (item.currentStage==='END') break
          expect(JSON.stringify(item)).not.toMatch(/"(?:rubric|scoringKey|exemplar|futureBranches)":/)
          if (wave==='T2') expect(item.currentStage).toBe('TASK')
          if (n===0) await send(node,'PRESENTED',{deliveryRef:'0'.repeat(64)},409)
          await send(node,'PRESENTED',{deliveryRef:page.presentation})
          if (item.currentStage==='TASK') {
            observed++
            if (observed===1 && afterFirstPresentation) await afterFirstPresentation()
            if (wave==='T1' && !technical) {
              await send(node,'REPORT_DISPLAY_FAILURE')
              const failure=(await get(child.url+'/native/draft',child.headers)).data.displayFailureRef
              await send(node,'CONTINUE_AFTER_FAILURE',{eventRef:failure})
              technical=true
            } else if (observed%2===0) await send(node,'SKIP',{reason:'synthetic skip'})
            else {
              await send(node,'WRITE',{text:'synthetic lesson work'})
              expect((await get(child.url+'/native/draft',child.headers)).data.text).toBe('synthetic lesson work')
              await send(node,'CONFIRM')
            }
          } else if (item.currentStage==='RESTUDY_PLAN') {
            if (condition==='SELF') {
              await send(node,'SET_ALLOCATION',{allocation:[0,2,0,0,0,0]})
              await send(node,'CONFIRM_PLAN',{},409)
              await send(node,'CONFIRM_PLAN',{confirmUnused:true})
            } else {
              await send(node,'SET_ALLOCATION',{allocation:[0,2,0,0,0,0]},409)
              await send(node,'CONFIRM_PLAN')
            }
          } else {
            if (item.currentStage==='MATERIAL' && ++materialIndex===2) {
              await send(node,'VIEW_CARD',{cardId:item.options[0].optionId})
              await send(node,'CONFIRM',{},409)
              page=await get(child.url+'/delivery')
              await send(node,'PRESENTED',{deliveryRef:page.presentation})
              await send(node,'TELEMETRY',{cardId:item.options[0].optionId,activeVisibleMs:1,hiddenMs:0})
            }
            await send(node,'CONFIRM')
          }
        }
        const end=(await get(child.url+'/native/draft',child.headers)).data
        expect(end.currentStage).toBe('END')
        expect(observed).toBe(wave==='T1'?6:2)
        const page=await get(child.url+'/delivery')
        const result=await post(child.url+'/submit',{expectedModuleRevision:child.revision,nativeFinal:{attemptEpoch:1,
          definitionHash:page.data.definitionHash,submissionId:randomUUID(),responses:end.confirmedResponses}},randomUUID(),actor.headers)
        expect(result.status,result.error?.code).toBe(200)
        const stored=await db.situationalRawSubmission.findUniqueOrThrow({where:{attemptId:child.id}})
        return decryptUnifiedRuntimePayload<SituationalRawSubmissionPayloadV1>(stored.payloadEncrypted)
      }
      const child=await launch(firstId,first.caseId)
      const beforeWork=(await get(child.url+'/delivery')).data
      const earlySubmit=await post(child.url+'/submit',{expectedModuleRevision:child.revision,nativeFinal:{attemptEpoch:1,
        definitionHash:beforeWork.definitionHash,submissionId:randomUUID(),responses:[{sceneKey:first.caseId+'-ENTRY',channelKey:'instruction_confirm',responseValue:'ACKNOWLEDGED'}]}},randomUUID(),actor.headers)
      expect(earlySubmit).toMatchObject({status:409,error:{code:'MODULES_PENDING'}})
      expect((await listed('T2')).map(r=>r.state)).toEqual(['AVAILABLE','UNASSIGNED'])
      const delayed=await appt(first.caseId,'T2')
      expect(delayed.status).toBe(200)
      const raw=await complete(child,first.condition,'T1')
      const stats=raw.responses.filter(r=>r.channelKey==='telemetry').flatMap(r=>JSON.parse(String(r.responseValue)) as {revisitCount:number}[])
      expect(stats.some(s=>s.revisitCount===1)).toBe(true)
      expect(raw.researchCapture?.unansweredReasons?.some(r=>r.reason==='TECHNICAL_FAILURE')).toBe(true)
      const firstJob=await finalize(firstId)
      expect((await db.teacherReportJob.findUniqueOrThrow({where:{id:firstJob}})).snapshot).toMatchObject({sessionKey:first.caseId,coreAttemptId:t1.data.attemptId,t1NativeId:null})
      expect(delayed.data.formId).toBeNull()
      const later=await launch(delayed.data.attemptId,first.caseId)
      const delayedRaw=await complete(later,first.condition,'T2')
      expect(delayedRaw.responses.filter(r=>r.channelKey==='elapsedHours')).toHaveLength(2)
      const done=await finalize(delayed.data.attemptId)
      expect((await db.teacherReportJob.findUniqueOrThrow({where:{id:done}})).snapshot).toMatchObject({sessionKey:first.caseId,coreAttemptId:t2.data.attemptId,t1NativeId:child.id})
      const next=await appt(second.caseId,'T1')
      expect(next.status).toBe(200)
      expect((await appt(second.caseId,'T2')).error.code).toBe('LESSON_UNASSIGNED')
      await expect(db.teacherAttempt.create({data:{id:randomUUID(),enrollmentId:actor.id,studyId:(await db.teacherAttempt.findUniqueOrThrow({where:{id:firstId}})).studyId,
        manifestId:t2.data.manifest.manifestId,sessionKey:second.caseId,wave:'T2',coreAttemptId:t2.data.attemptId,t1NativeId:child.id,
        moduleOrder:[second.caseId],startedAt:new Date(),windowSnapshot:{}}})).rejects.toThrow()
      const secondChild=await launch(next.data.attemptId,second.caseId)
      const partial=await appt(second.caseId,'T2')
      const partialRaw=await complete(await launch(partial.data.attemptId,second.caseId),second.condition,'T2',async()=>{
        await complete(secondChild,second.condition,'T1')
      })
      expect(partialRaw.responses.filter(r=>r.channelKey==='elapsedHours').map(r=>r.sceneKey)).toEqual([second.caseId+'-DELAYED-02'])
      const extra='/enrollments/'+other.id, otherCore=await post(extra+'/attempts',{wave:'T1',resume:true},randomUUID(),other.headers)
      const otherMain='/attempts/'+otherCore.data.attemptId, otherRefs=await get(otherMain+'/receipts',other.headers)
      expect((await post(otherMain+'/finalize',{expectedRevision:otherRefs.revision,receiptRefs:[],finalizeIncomplete:true},randomUUID(),other.headers)).status).toBe(202)
      const orders=(await get(extra+'/development-lessons?wave=T1',other.headers)).data.cases
      const discarded=await post(extra+'/development-lessons/'+orders[0].caseId+'/attempts',{wave:'T1',resume:true},randomUUID(),other.headers)
      await db.teacherAttempt.update({where:{id:discarded.data.attemptId},data:{state:'INVALIDATED'}})
      const afterInvalidation=(await get(extra+'/development-lessons?wave=T1',other.headers)).data.cases
      expect(afterInvalidation.map((c:{state:string})=>c.state)).toEqual(['INVALIDATED','AVAILABLE'])
      const sibling=await db.teacherAttempt.findUniqueOrThrow({where:{id:partial.data.attemptId}})
      await expect(db.teacherAttempt.update({where:{id:sibling.id},data:{t1NativeId:child.id}})).rejects.toThrow()
      await expect(db.teacherAttempt.update({where:{id:firstId},data:{sessionKey:'CORE'}})).rejects.toThrow()
      expect((await post(prefix+'/withdraw',{scope:'DELETE_IDENTIFIABLE',expectedRevision:1},randomUUID(),actor.headers)).status).toBe(202)
      expect(await db.teacherAttempt.count({where:{enrollmentId:actor.id}})).toBe(0)
      expect(await db.situationalAttempt.count({where:{id:{in:[child.id,later.id]}}})).toBe(0)
    } finally {release=undefined}
  },120000)

  it.skipIf(!process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT).each(['T0','T2','T3'] as const)('seals twelve private resource responses at %s without scoring or choosing a goal',async wave=>{
    const root=process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT!
    try {
      release={publication:loadPublicationCatalog(root,'C'),delivery:loadPracticeCatalog(root,'C')}
      const days=wave==='T0'?-1:wave==='T2'?21:70
      const date=(offset:number)=>new Date(Date.now()-offset*86400000).toISOString()
      const plan=wave==='T0'?{...schedule,plannedStart:date(-1),plannedEnd:date(-2)}:
        {...schedule,plannedStart:date(days+1),plannedEnd:date(days),actualStart:date(days+1),actualEnd:date(days)}
      await db.teacherProjectScope.update({where:{projectId},data:{cohortPlan:[plan]}})
      const {path}=await activeTeacherStudy({...draft,scenario:'C',selectedModules:[...release.publication.required]})
      const actor=await enrollVisit(path,'east'),other=await enrollVisit(path,'east')
      const visit='/enrollments/'+actor.id+'/attempts'
      const open=()=>post(visit,{wave,resume:true},randomUUID(),actor.headers)
      const start=await open()
      expect(start.status).toBe(200)
      const {attemptId,attemptEpoch,formId}=start.data,main='/attempts/'+attemptId,prefix=main+'/modules/'
      const get=async(url:string,headers:Record<string,string>=actor.headers)=>{
        const r=await fetch(origin+url,{headers})
        expect(r.status).toBe(200)
        return r.json()
      }
      const moduleIds=['C-FORM-'+formId,'C-RESOURCES']
      expect(start.data.modules.filter((m:{kind:string})=>m.kind==='PARTICIPANT_RUNTIME').map((m:{moduleId:string})=>m.moduleId)).toEqual(moduleIds)
      expect((await fetch(origin+prefix+'C-RESOURCES/delivery',{headers:actor.headers})).status).toBe(409)
      const kit=JSON.parse(readFileSync(join(root,'fixtures/C_scoring_examples.json'),'utf8'))
      const fixture=kit.cases.find((example:{fixtureId:string})=>example.fixtureId==='C-FX-19')
      expect(fixture).toBeDefined()
      const source=release.delivery.slots.get('C-RESOURCES')!.selfReport!
      if (source.moduleId!=='C-RESOURCES') throw new Error('Missing C resource source')
      let childId=''
      const expected=new Map<string,string|null>()
      for (const moduleId of moduleIds) {
        const resource=moduleId==='C-RESOURCES',slot=prefix+moduleId
        let page=await get(slot+'/delivery')
        for (let n=0;n<28 && page.data.items[0].type!=='MODULE_INSTRUCTION';n++) {
          expect((await post(slot+'/practice',{revision:page.revision,pageId:page.data.items[0].itemId,action:'CONFIRM_PAGE'},randomUUID(),actor.headers)).status).toBe(200)
          page=await get(slot+'/delivery')
        }
        const launched=await post(slot+'/native/start',{revision:page.revision,pageId:moduleId+'-ENTRY',instructionConfirm:'ACKNOWLEDGED'},randomUUID(),actor.headers)
        expect(launched.status).toBe(200)
        const proof={...actor.headers,'X-Teacher-Launch-Context':launched.data.launchContextToken}
        const save=async(action:string,nodeKey:string,extra:Record<string,unknown>={})=>{
          const res=await post(slot+'/native/draft',{action,nodeKey,revision,...extra},randomUUID(),proof,'PATCH')
          expect(res.status).toBe(200)
          revision=res.data.nativeDraftRevision
        }
        let revision=1
        for (let index=0;index<12;index++) {
          const screen=(await get(slot+'/delivery')).data.items[0],node=screen.itemId
          if (resource) {
            const item=source.items[index]
            expect(screen).toMatchObject({type:'SELF_REPORT_ORDINAL',itemId:item.itemId,confidenceOptions:[]})
            expect(screen.options).toHaveLength(7)
            expect(screen.options.every((o:object)=>Object.keys(o).sort().join(',')==='optionId,text')).toBe(true)
          }
          await save('PRESENTED',node)
          if (!resource) {await save('SKIP',node);continue}
          const item=source.items[index],fixtureValue=fixture.input.resources[item.construct]
          const option=wave==='T3'?null:fixtureValue?item.options.find(o=>o.rawValue===fixtureValue)!.optionId:
            index%3===0?'NOT_APPLICABLE':index%3===1?'PREFER_NOT_TO_SAY':null
          expected.set(node,option)
          if (!option) {await save('SKIP',node);continue}
          await save('SELECT',node,{optionId:option})
          if (index===1) {
            const resumed=await open()
            proof['X-Teacher-Launch-Context']=resumed.data.modules.find((m:{moduleId:string})=>m.moduleId===moduleId).launchContextToken
            expect((await get(slot+'/native/draft',proof)).data.optionId).toBe(option)
          }
          await save('CONTINUE',node)
        }
        const end=(await get(slot+'/native/draft',proof)).data
        expect(end.currentStage).toBe('END')
        if (resource) {
          expect(end).not.toHaveProperty('selectedTopics')
          childId=launched.data.nativeAttemptId
          expect((await fetch(origin+slot+'/native/draft',{headers:{...other.headers,'X-Teacher-Launch-Context':proof['X-Teacher-Launch-Context']}})).status).toBe(403)
          expect((await fetch(origin+slot+'/native/draft',{headers:{Cookie:cookie}})).status).toBe(403)
        }
        const done=await post(slot+'/submit',{expectedModuleRevision:revision,nativeFinal:{attemptEpoch,definitionHash:page.data.definitionHash,
          submissionId:randomUUID(),responses:end.confirmedResponses}},randomUUID(),actor.headers)
        expect(done.status).toBe(200)
      }
      const row=await db.situationalAttempt.findUniqueOrThrow({where:{id:childId}})
      const facts=resourceFacts(source,row)
      expect(facts.resourceTotal).toEqual(fixture.expected.resourceTotal)
      expect(decryptUnifiedRuntimePayload<{metrics:unknown[]}>(row.resultEncrypted!).metrics).toEqual([])
      const raw=await db.situationalRawSubmission.findUniqueOrThrow({where:{attemptId:childId}})
      const payload=decryptUnifiedRuntimePayload<SituationalRawSubmissionPayloadV1>(raw.payloadEncrypted)
      expect(payload.researchCapture!.unansweredReasons!.length).toBe([...expected.values()].filter(v=>v===null).length)
      for (const fact of facts.items) {
        const chosen=expected.get(fact.itemId)
        expect(fact.optionId).toBe(chosen)
        const value=wave==='T3'?undefined:fixture.input.resources[fact.construct]
        expect(fact).toMatchObject({rawValue:value??null,status:value?'ANSWERED':'SKIPPED',missingReason:value?null:chosen??'PARTICIPANT_SKIPPED'})
        expect(payload.responses.find(r=>r.sceneKey===fact.itemId+'-RESPONSE')?.responseValue??null).toBe(chosen)
      }
      const refs=await get(main+'/receipts')
      expect(refs.data.receiptRefs).toHaveLength(2)
      expect((await post(main+'/finalize',{expectedRevision:refs.revision,receiptRefs:refs.data.receiptRefs,finalizeIncomplete:false},randomUUID(),actor.headers)).status).toBe(202)
    } finally {release=undefined}
  },90000)

  it.skipIf(!process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT).each(['mixed','allSkipped'] as const)('seals both A fixed modules, both staged learning cases and self-selected reflection with %s evidence',async mode=>{
    const root=process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT!
    try {
      release={publication:loadPublicationCatalog(root,'A'),delivery:loadPracticeCatalog(root,'A')}
      const {path}=await activeTeacherStudy({...draft,selectedModules:[...new Set([...release.publication.required,'A-REFLECTION'])]})
      const actor=await enrollVisit(path),visit='/enrollments/'+actor.id+'/attempts'
      const open=()=>post(visit,{wave:'SINGLE',resume:true},randomUUID(),actor.headers)
      const {attemptId,attemptEpoch,modules}=(await open()).data
      const prefix='/attempts/'+attemptId+'/modules/'
      const read=async(path:string)=>{const res=await fetch(origin+path,{headers:actor.headers});expect(res.status).toBe(200);return res.json()}
      expect(modules.slice(0,2).map((m:{moduleId:string})=>m.moduleId)).toEqual(['A-REASONING','A-SJT'])
      for (const {moduleId} of modules.slice(0,2)) {
        const reasoning=moduleId==='A-REASONING',slot=prefix+moduleId
        let page=await read(slot+'/delivery')
        for (let i=0;i<32 && page.data.items[0].type!=='MODULE_INSTRUCTION';i++) {
          expect((await post(slot+'/practice',{revision:page.revision,pageId:page.data.items[0].itemId,action:'CONFIRM_PAGE'},randomUUID(),actor.headers)).status).toBe(200)
          page=await read(slot+'/delivery')
        }
        const {definitionHash}=page.data
        const started=await post(slot+'/native/start',{revision:page.revision,pageId:page.data.items[0].itemId,instructionConfirm:'ACKNOWLEDGED'},randomUUID(),actor.headers)
        expect(started.status).toBe(200)
        const child=started.data.nativeAttemptId, headers={...actor.headers,'X-Teacher-Launch-Context':started.data.launchContextToken}
        let revision=1
        const responses=[{sceneKey:moduleId+'-ENTRY',channelKey:'instruction_confirm',responseValue:'ACKNOWLEDGED'}]
        const save=async(action:string,nodeKey:string,more:Record<string,unknown>={})=>{
          const result=await post(slot+'/native/draft',{action,nodeKey,revision,...more},randomUUID(),headers,'PATCH')
          expect(result.status).toBe(200)
          revision=result.data.nativeDraftRevision
        }
        const hidden:string[]=[]
        for (let i=0;i<12;i++) {
          const screen=(await read(slot+'/delivery')).data.items[0],node=screen.itemId
          expect(screen.currentStage).toBe('RESPONSE')
          await save('PRESENTED',node)
          if (i===0 && reasoning) {
            const timeout=await post(slot+'/native/draft',{origin:'ONLINE',itemId:node,status:'TIMEOUT'},randomUUID(),headers,'PATCH')
            expect(timeout).toMatchObject({status:422,error:{code:'ONLINE_TIMEOUT_NOT_SUPPORTED'}})
          }
          if (mode==='allSkipped' || i%4===0) {await save('SKIP',node);hidden.push(node);continue}
          const nonanswer=i%4===1
          const option=nonanswer?(reasoning?'DONT_KNOW':'UNABLE_TO_JUDGE'):screen.options[0].optionId
          await save('SELECT',node,{optionId:option})
          await save('CONTINUE',node)
          responses.push({sceneKey:node,channelKey:'answer',responseValue:option})
          if (!reasoning || nonanswer) {hidden.push(node);continue}
          if (i===2) {
            const resumed=await open()
            const module=resumed.data.modules.find((m:{moduleId:string})=>m.moduleId===moduleId)
            expect(module.nativeAttemptId).toBe(child)
            headers['X-Teacher-Launch-Context']=module.launchContextToken
          }
          expect((await read(slot+'/delivery')).data.items[0].currentStage).toBe('CONFIDENCE')
          await save('PRESENTED',node)
          if (i%4===3) {await save('SKIP',node);continue}
          await save('CONFIDENCE',node,{value:75})
          await save('CONTINUE',node)
          responses.push({sceneKey:node,channelKey:'confidence',responseValue:'c75'})
        }
        const recovered=(await (await fetch(origin+slot+'/native/draft',{headers})).json()).data
        expect(recovered.confirmedResponses).toEqual(responses)
        const key=randomUUID(),body={expectedModuleRevision:revision,nativeFinal:{submissionId:randomUUID(),definitionHash,attemptEpoch,responses:recovered.confirmedResponses}}
        const done=await post(slot+'/submit',body,key,actor.headers)
        expect(done.status).toBe(200)
        expect((await post(slot+'/submit',body,key,actor.headers)).data).toEqual(done.data)
        const raw=await db.situationalRawSubmission.findUniqueOrThrow({where:{attemptId:child}})
        expect(raw.payloadHash).toBe(done.data.receipt.payloadHash)
        const payload=decryptUnifiedRuntimePayload<SituationalRawSubmissionPayloadV1>(raw.payloadEncrypted)
        const cap=payload.researchCapture!
        expect(payload.responses.map(({sceneKey,channelKey,responseValue})=>({sceneKey,channelKey,responseValue}))).toEqual(responses)
        expect(cap.events.filter(e=>e.type==='NODE_EXPOSED')).toHaveLength(13)
        expect(cap.events.filter(e=>e.type==='PROBE_EXPOSED')).toHaveLength(reasoning && mode==='mixed'?6:0)
        expect(cap.events.filter(e=>e.stageKey==='confidence' && hidden.includes(e.nodeKey))).toEqual([])
        expect(cap.unansweredReasons?.filter(r=>r.channelKey==='answer')).toHaveLength(mode==='allSkipped'?12:3)
        expect(cap.unansweredReasons?.filter(r=>r.channelKey==='confidence')).toHaveLength(reasoning && mode==='mixed'?3:0)
        const {source,definition}=release.delivery.slots.get(moduleId)!.fixed!
        const group=factsFromNativeChoices(source,payload).groups[0]
        expect(group.validCount).toBe(mode==='allSkipped'?0:reasoning?9:6)
        if (mode==='allSkipped') expect(group).toMatchObject({earned:null,validMax:null,coverage:0})
        if (reasoning && mode==='mixed') {
          const evidence={definition,definitionHash,assignment:deriveSituationalAssignment(definition,child,definitionHash),responses:payload.responses,capture:cap}
          expect(()=>validateSituationalResearchCapture(evidence)).toThrow('unexposed or unconfirmed')
          const anchor=cap.events.find(e=>e.type==='STAGE_CONFIRMED' && e.nodeKey===hidden[0])!
          const fake=[...cap.events]
          fake.splice(fake.indexOf(anchor)+1,0,{...anchor,type:'PROBE_EXPOSED',stageKey:'confidence'})
          expect(()=>validateSituationalResearchCapture({...evidence,capture:{...cap,events:fake}},'TEACHER_A_REASONING_V1')).toThrow('unadministered')
          const missing={nodeKey:hidden[0],channelKey:'confidence',reason:'PARTICIPANT_SKIPPED' as const}
          expect(()=>validateSituationalResearchCapture({...evidence,capture:{...cap,unansweredReasons:[...cap.unansweredReasons!,missing]}},'TEACHER_A_REASONING_V1')).toThrow('unadministered')
        }
      }
      const slot=prefix+'A-LEARNING', compiled=release.delivery.slots.get('A-LEARNING')!.learning!
      const bank=JSON.parse(readFileSync(join(root,'seeds/A_bank.json'),'utf8')) as {
        dynamicCases:{caseId:string;materialId:string;feedbackText:string;sequence:{stepId:string;itemIds?:string[]}[]}[]
        learningMaterials:{materialId:string;text:string}[];items:{itemId:string;key?:string}[]}
      const page=async()=>(await read(slot+'/delivery')).data.items[0]
      const instruction=await read(slot+'/delivery')
      expect(instruction.data.items[0].type).toBe('MODULE_INSTRUCTION')
      const entry=await post(slot+'/native/start',{revision:instruction.revision,pageId:'A-LEARNING-ENTRY',instructionConfirm:'ACKNOWLEDGED'},randomUUID(),actor.headers)
      expect(entry.status).toBe(200)
      const child=entry.data.nativeAttemptId,headers={...actor.headers,'X-Teacher-Launch-Context':entry.data.launchContextToken}
      const recover=async()=>(await (await fetch(origin+slot+'/native/draft',{headers})).json()).data
      let revision=1
      const save=async(action:string,nodeKey:string,extra:Record<string,unknown>={},status=200)=>{
        const result=await post(slot+'/native/draft',{revision,nodeKey,action,...extra},randomUUID(),headers,'PATCH')
        expect(result.status).toBe(status)
        if (status===200) revision=result.data.nativeDraftRevision
        return result
      }
      const text='🙂'.repeat(1000), mixed=mode==='mixed'
      for (const [caseIndex,c] of bank.dynamicCases.entries()) {
        const material=bank.learningMaterials.find(x=>x.materialId===c.materialId)!.text
        for (const [n,step] of c.sequence.entries()) {
          const screen=await page()
          expect(screen.currentStage).toBe(step.stepId)
          if (n===0 || n===2 || n===4) {
            expect(JSON.stringify(screen)).not.toContain(c.feedbackText)
            expect(JSON.stringify(screen)).not.toContain(material)
            await save('PRESENTED',c.sequence[n+1].stepId,{},409)
            for (const [j,id] of step.itemIds!.entries()) {
              const q=await page()
              expect(q).toMatchObject({itemId:id,type:'SINGLE_CHOICE',unlockedTeachingText:''})
              if (j===0) await save('CONFIRM_STAGE',id,{},409)
              await save('PRESENTED',id)
              if (!mixed || (n===0 && j===1)) {await save('SKIP',id);continue}
              const option=bank.items.find(v=>v.itemId===id)!.key!
              await save('SELECT',id,{optionId:option})
              await save('CONTINUE',id)
              if (n===0 && j===0) {
                await save('BACK',step.itemIds![1])
                expect((await recover()).value).toBe(option)
                await save('SELECT',id,{optionId:'DONT_KNOW'})
                await save('CONTINUE',id)
              }
            }
            const summary=await page()
            expect(summary).toMatchObject({type:'STAGE_REVIEW',currentStage:step.stepId})
            if (!mixed || n===0) expect(summary.stimulusText).toContain('已跳过')
            await save('CONFIRM_STAGE',summary.itemId,{},409)
            await save('PRESENTED',summary.itemId)
            await save('BACK',summary.itemId)
            const previous=(await page()).itemId
            await save('CONTINUE',previous)
            await save('CONFIRM_STAGE',summary.itemId,{},409)
            await save('PRESENTED',summary.itemId)
            await save('CONFIRM_STAGE',summary.itemId)
            await save('BACK',summary.itemId,{},409)
          } else if (n===1 || n===3) {
            expect(screen.unlockedTeachingText).toBe(n===1?material:c.feedbackText)
            if (n===1) expect(JSON.stringify(screen)).not.toContain(c.feedbackText)
            await save('READ',screen.itemId,{},409)
            if (n===1 && !caseIndex) {
              await save('REPORT_DISPLAY_FAILURE',screen.itemId)
              const issue=await recover()
              expect(issue).toMatchObject({currentNodeKey:screen.itemId,needsRedisplay:true,presented:false,displayFailureRef:expect.any(String)})
              await save('CONTINUE_AFTER_FAILURE',screen.itemId,{eventRef:randomUUID()},409)
              await save('READ',screen.itemId,{},409)
              const resumed=await open()
              headers['X-Teacher-Launch-Context']=resumed.data.modules.find((v:{moduleId:string})=>v.moduleId==='A-LEARNING').launchContextToken
              expect((await page()).unlockedTeachingText).toBe(material)
              if (mixed) {
                expect((await recover()).displayFailureRef).toBe(issue.displayFailureRef)
                await save('CONTINUE_AFTER_FAILURE',screen.itemId,{eventRef:issue.displayFailureRef})
                continue
              }
              await save('PRESENTED',screen.itemId)
              await save('CONTINUE_AFTER_FAILURE',screen.itemId,{eventRef:issue.displayFailureRef},409)
            }
            await save('PRESENTED',screen.itemId)
            if (mixed && n===3 && caseIndex===1) {
              await save('CONTINUE_AFTER_FAILURE',screen.itemId,{eventRef:randomUUID()},409)
              await save('REPORT_DISPLAY_FAILURE',screen.itemId)
              const {displayFailureRef}=await recover()
              await save('READ',screen.itemId,{},409)
              await save('PRESENTED',screen.itemId)
              await save('CONTINUE_AFTER_FAILURE',screen.itemId,{eventRef:displayFailureRef},409)
            }
            await save(mixed && (n===3 || caseIndex===1)?'READ':'SKIP',screen.itemId)
          } else {
            const fieldId=screen.responseFields[0].fieldId
            expect(screen).toMatchObject({type:'OPEN_TEXT',responseFields:[{fieldId,maxUtf16Length:2000}]})
            await save('PRESENTED',screen.itemId)
            await save('CONFIRM_STAGE',screen.itemId,{},409)
            if (mixed && !caseIndex) {
              await save('WRITE_FIELD',screen.itemId,{fieldId,text})
              await save('WRITE_FIELD',screen.itemId,{fieldId,text:text+'x'},422)
              expect((await recover()).value).toBe(text)
              await save('CONFIRM_STAGE',screen.itemId)
            } else await save('SKIP',screen.itemId)
          }
        }
      }
      const fresh=await open()
      headers['X-Teacher-Launch-Context']=fresh.data.modules.find((v:{moduleId:string})=>v.moduleId==='A-LEARNING').launchContextToken
      const end=await read(slot+'/delivery'), restored=await recover()
      expect(end.data.items[0].currentStage).toBe('END')
      const body={expectedModuleRevision:restored.nativeDraftRevision,nativeFinal:{submissionId:randomUUID(),attemptEpoch:fresh.data.attemptEpoch,
        definitionHash:end.data.definitionHash,responses:restored.confirmedResponses}}
      const key=randomUUID(), done=await post(slot+'/submit',body,key,actor.headers)
      expect(done.status).toBe(200)
      expect((await post(slot+'/submit',body,key,actor.headers)).data).toEqual(done.data)
      const raw=await db.situationalRawSubmission.findUniqueOrThrow({where:{attemptId:child}})
      const payload=decryptUnifiedRuntimePayload<SituationalRawSubmissionPayloadV1>(raw.payloadEncrypted)
      const facts=compiled.factsFromFinal({id:child,attemptEpoch},payload)
      expect(facts.items).toHaveLength(18)
      expect(facts.baseline.validCount).toBe(mixed?4:0)
      expect(facts.caseEvidence.map(e=>e.learningInterpretationAllowed)).toEqual([false,mixed])
      expect(facts.caseEvidence[0]).toMatchObject({materialStatus:mixed?'TECHNICAL_INVALID':'SKIPPED',flags:['MATERIAL_NOT_VIEWED'],near:{earned:mixed?3:null,validMax:mixed?3:null},far:{earned:mixed?3:null,validMax:mixed?3:null}})
      expect(payload.researchCapture?.events.filter(e=>e.type==='NODE_CONFIRMED')).toHaveLength(13)
      expect(payload.responses.filter(r=>r.responseValue===text)).toHaveLength(mixed?1:0)
      const technical=payload.researchCapture?.unansweredReasons?.filter(r=>r.reason==='TECHNICAL_FAILURE')
      expect(technical).toEqual(mixed?[{nodeKey:bank.dynamicCases[0].sequence[1].stepId,channelKey:'disposition',reason:'TECHNICAL_FAILURE'}]:[])
      const row=await db.situationalAttempt.findUniqueOrThrow({where:{id:child}})
      const saved=decryptUnifiedRuntimePayload<{steps:{displayFailure?:{source:string;count:number}}[]}>(row.teacherDraftCipher!)
      const failures=saved.steps.flatMap(s=>s.displayFailure?[s.displayFailure]:[])
      expect(failures).toHaveLength(mixed?2:1)
      for (const failure of failures) expect(failure).toMatchObject({source:'PARTICIPANT_DISPLAY',count:1})
      expect(decryptUnifiedRuntimePayload<{metrics:unknown[]}>(row.resultEncrypted!).metrics).toEqual([])
      const ref=await read('/attempts/'+attemptId+'/receipts')
      expect(ref.data.receiptRefs).toContainEqual(done.data.receipt)
      const reflectionSlot=prefix+'A-REFLECTION', reflection=release.delivery.slots.get('A-REFLECTION')!.selfReport!
      if (reflection.moduleId!=='A-REFLECTION') throw new Error('Missing frozen A reflection module')
      const source=JSON.parse(readFileSync(join(root,'fixtures/A_scoring_examples.json'),'utf8')).cases as {
        caseId:string;input:{values:Record<string,number>;selectedTopics:string[]};expected:{total:null;displayedTopics:string[]}
      }[]
      const fixture=source.find(example=>example.caseId==='A-FX-09-REFLECTION-NO-TOTAL')!
      const entryPage=await read(reflectionSlot+'/delivery')
      const spec=readFileSync(join(root,'docs/02_A_new_teacher.md'),'utf8')
      const guidance=spec.split('### 3.5 ')[1].split('引导：“')[1].split('”')[0]
      expect(guidance.length).toBeGreaterThan(0)
      expect(entryPage.data.items[0]).toMatchObject({type:'MODULE_INSTRUCTION',stimulusText:guidance})
      const launch=await post(reflectionSlot+'/native/start',{revision:entryPage.revision,pageId:'A-REFLECTION-ENTRY',instructionConfirm:'ACKNOWLEDGED'},randomUUID(),actor.headers)
      expect(launch.status).toBe(200)
      const target=launch.data.nativeAttemptId, proof={...actor.headers,'X-Teacher-Launch-Context':launch.data.launchContextToken}
      let rev=1
      const act=async(action:string,nodeKey:string,more:Record<string,unknown>={},expected=200)=>{
        const r=await post(reflectionSlot+'/native/draft',{action,nodeKey,revision:rev,...more},randomUUID(),proof,'PATCH')
        expect(r.status).toBe(expected)
        if (expected===200) rev=r.data.nativeDraftRevision
      }
      const restore=async()=>{
        const res=await fetch(origin+reflectionSlot+'/native/draft',{headers:proof})
        expect(res.status).toBe(200)
        return (await res.json()).data
      }
      for (const item of reflection.items) {
        const screen=(await read(reflectionSlot+'/delivery')).data.items[0]
        expect(screen).toMatchObject({itemId:item.itemId,type:'SELF_RATING'})
        expect(screen.options).toHaveLength(5)
        expect(Object.keys(screen.options[0]).sort()).toEqual(['optionId','text'])
        expect(JSON.stringify(screen)).not.toContain(item.feedback.reflection)
        await act('SAVE_TOPICS',item.itemId,{selectedTopics:[item.itemId]},409)
        await act('PRESENTED',item.itemId)
        if (!mixed) {await act('SKIP',item.itemId);continue}
        const chosen=item.options.find(o=>o.value===fixture.input.values[item.itemId])!.optionId
        await act('SELECT',item.itemId,{optionId:chosen})
        expect((await restore()).optionId).toBe(chosen)
        await act('CONTINUE',item.itemId)
      }
      const topics=(await read(reflectionSlot+'/delivery')).data.items[0]
      expect(topics.options).toEqual(reflection.items.map(i=>({optionId:i.itemId,text:i.construct})))
      await act('CONFIRM_TOPICS',topics.itemId,{},409)
      await act('PRESENTED',topics.itemId)
      await act('SAVE_TOPICS',topics.itemId,{selectedTopics:['unassigned']},409)
      const ids=mixed?fixture.input.selectedTopics:fixture.input.selectedTopics.slice(0,1)
      const invalid=await post(reflectionSlot+'/native/draft',{action:'SAVE_TOPICS',nodeKey:topics.itemId,revision:rev,
        selectedTopics:reflection.items.slice(0,3).map(i=>i.itemId)},randomUUID(),proof,'PATCH')
      expect(invalid.status).toBe(422)
      const duplicate=await post(reflectionSlot+'/native/draft',{action:'SAVE_TOPICS',nodeKey:topics.itemId,revision:rev,selectedTopics:[ids[0],ids[0]]},randomUUID(),proof,'PATCH')
      expect(duplicate.status).toBe(422)
      const draftRow=await db.situationalAttempt.findUniqueOrThrow({where:{id:target}})
      const empty=readSelfReportDraft(draftRow)
      if (empty.version!==5) throw new Error('Expected an A reflection draft')
      advanceSelfReportDraft(reflection,empty,{action:'CONFIRM_TOPICS',revision:rev,nodeKey:topics.itemId},new Date().toISOString())
      expect(selfReportEvidence(reflection,empty,{definitionHash:draftRow.definitionHash,attemptEpoch}).responses.length).toBe(mixed?9:1)
      expect(empty.selectedTopics).toEqual([])
      await act('SAVE_TOPICS',topics.itemId,{selectedTopics:ids})
      const resume=await open()
      proof['X-Teacher-Launch-Context']=resume.data.modules.find((m:{moduleId:string})=>m.moduleId==='A-REFLECTION').launchContextToken
      expect((await restore()).selectedTopics).toEqual(ids)
      await act('CONFIRM_TOPICS',topics.itemId)
      const restoredReflection=await restore()
      const finalReflection={expectedModuleRevision:restoredReflection.nativeDraftRevision,nativeFinal:{attemptEpoch,
        definitionHash:entryPage.data.definitionHash,submissionId:randomUUID(),responses:restoredReflection.confirmedResponses}}
      const receipt=await post(reflectionSlot+'/submit',finalReflection,randomUUID(),actor.headers)
      expect(receipt.status).toBe(200)
      const completed=await db.situationalAttempt.findUniqueOrThrow({where:{id:target}})
      const reportInput=reflectionFacts(reflection,completed)
      expect(reportInput.total).toBeNull()
      expect(reportInput.values).toEqual(mixed?fixture.input.values:Object.fromEntries(reflection.items.map(i=>[i.itemId,null])))
      expect(reportInput.selectedTopics).toEqual(ids)
      expect(reportInput.displayedTopics).toEqual(fixture.expected.displayedTopics.slice(0,ids.length))
      expect(reportInput.selectedActions).toEqual(ids.map(id=>reflection.items.find(i=>i.itemId===id)!.feedback.reflection))
      const reflectionRaw=await db.situationalRawSubmission.findUniqueOrThrow({where:{attemptId:target}})
      const capture=decryptUnifiedRuntimePayload<SituationalRawSubmissionPayloadV1>(reflectionRaw.payloadEncrypted)
      expect(capture.researchCapture!.unansweredReasons).toHaveLength(mixed?0:8)
      expect(decryptUnifiedRuntimePayload<{metrics:unknown[]}>(completed.resultEncrypted!).metrics).toEqual([])
      const refs=await read('/attempts/'+attemptId+'/receipts')
      expect(refs.data.receiptRefs).toHaveLength(4)
      const finalVisit=await post('/attempts/'+attemptId+'/finalize',{expectedRevision:refs.revision,receiptRefs:refs.data.receiptRefs,finalizeIncomplete:false},randomUUID(),actor.headers)
      expect(finalVisit.status).toBe(202)

    } finally {release=undefined}
  },90000)

  it.skipIf(!process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT)('delivers all 24 scoped B frames and seals only confirmed native observation fields',async()=>{
    const root=process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT!
    try {
      release={publication:loadPublicationCatalog(root,'B'),delivery:loadPracticeCatalog(root,'B')}
      const {path,studyId}=await activeTeacherStudy({...draft,scenario:'B',selectedModules:[...release.publication.required]})
      const actor=await enrollVisit(path),other=await enrollVisit(path)
      const visit='/enrollments/'+actor.id+'/attempts'
      const {attemptId,attemptEpoch,modules}=(await post(visit,{wave:'SINGLE',resume:true},randomUUID(),actor.headers)).data
      const prefix='/attempts/'+attemptId+'/modules/', slot=prefix+'B-OBS'
      expect(modules[0].moduleId).toBe('B-OBS')
      const read=async(path:string,headers:Record<string,string>=actor.headers)=>{const r=await fetch(origin+path,{headers});return {status:r.status,...await r.json()}}
      let page=await read(slot+'/delivery')
      for (let i=0;i<28 && page.data.items[0].type!=='MODULE_INSTRUCTION';i++) {
        expect((await post(slot+'/practice',{revision:page.revision,pageId:page.data.items[0].itemId,action:'CONFIRM_PAGE'},randomUUID(),actor.headers)).status).toBe(200)
        page=await read(slot+'/delivery')
      }
      expect(page.data.items[0].type).toBe('MODULE_INSTRUCTION')
      const entry=await post(slot+'/native/start',{revision:page.revision,pageId:page.data.items[0].itemId,instructionConfirm:'ACKNOWLEDGED'},randomUUID(),actor.headers)
      expect(entry.status).toBe(200)
      const child=entry.data.nativeAttemptId, headers={...actor.headers,'X-Teacher-Launch-Context':entry.data.launchContextToken}
      const assetBase=new URL(origin).origin
      const files=JSON.parse(readFileSync(join(root,'manifest.json'),'utf8')).files as {path:string;sha256:string}[]
      const responses=[{sceneKey:'B-OBS-ENTRY',channelKey:'instruction_confirm',responseValue:'ACKNOWLEDGED'}]
      const text='  合成课堂观察记录 🙂  ', source=release.delivery.slots.get('B-OBS')!.storyboard!
      let revision=1,previousUrl=''
      const save=async(action:string,nodeKey:string,more:Record<string,unknown>={},expected=200)=>{
        const r=await post(slot+'/native/draft',{action,nodeKey,revision,...more},randomUUID(),headers,'PATCH')
        expect(r.status).toBe(expected)
        if (r.status===200) revision=r.data.nativeDraftRevision
        return r
      }
      for (const [i,board] of source.boards.entries()) {
        const screen=(await read(slot+'/delivery')).data.items[0],node=screen.itemId
        expect(screen).toMatchObject({itemId:board.itemId,type:'FRAME_SEQUENCE_OPEN',currentStage:'RESPONSE'})
        expect(screen.frames.map((f:{frameId:string})=>f.frameId)).toEqual(board.stimulus.frames.map(f=>f.frameId))
        expect(screen.responseFields.map((f:{fieldId:string})=>f.fieldId)).toEqual(board.responseFields.map(f=>f.id))
        const first=screen.frames[0],field=screen.responseFields[0]
        if (!i) {
          expect((await fetch(assetBase+first.assetUrl,{headers:actor.headers})).status).toBe(403)
          expect((await fetch(assetBase+first.assetUrl,{headers:{Cookie:cookie,'X-Teacher-Launch-Context':headers['X-Teacher-Launch-Context']}})).status).toBe(403)
          expect((await fetch(assetBase+first.assetUrl,{headers:{...other.headers,'X-Teacher-Launch-Context':headers['X-Teacher-Launch-Context']}})).status).toBe(403)
          const future=source.boards[1]
          const futurePath=origin+slot+'/items/'+future.itemId+'/frames/'+future.stimulus.frames[0].frameId
          expect((await fetch(futurePath,{headers})).status).toBe(404)
          await save('WRITE_FIELD',node,{fieldId:field.fieldId,text},409)
        }
        if (previousUrl) expect((await fetch(previousUrl,{headers})).status).toBe(404)
        await save('PRESENTED',node,{renderMode:i%2?'ACCESSIBLE_TEXT':'STORYBOARD_SVG'})
        for (const [n,frame] of screen.frames.entries()) {
          const response=await fetch(assetBase+frame.assetUrl,{headers})
          expect(response.status).toBe(200)
          expect(response.headers.get('Content-Type')).toContain('image/svg+xml')
          expect(response.headers.get('Cache-Control')).toContain('no-store')
          const hash=createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex')
          expect(hash).toBe(files.find(f=>f.path===board.stimulus.frames[n].asset)!.sha256)
          expect(frame.accessibleText).toContain(board.stimulus.frames[n].teacher.name)
          await save('VIEW_FRAME',node,{frameId:frame.frameId})
        }
        previousUrl=assetBase+first.assetUrl
        if (i===source.boards.length-1) {
          const failed={frameId:first.frameId}, original=source.assets
          const wrongMode=await save('CONFIRM_ASSET_FAILURE',node,failed,409)
          expect(wrongMode.error.code).toBe('TECHNICAL_EVIDENCE_REQUIRED')
          await save('PRESENTED',node,{renderMode:'STORYBOARD_SVG'})
          await save('WRITE_FIELD',node,{fieldId:field.fieldId,text})
          expect((await save('CONFIRM_ASSET_FAILURE',node,failed,409)).error.code).toBe('FRAME_AVAILABLE')
          const temporary=mkdtempSync(join(tmpdir(),'teacher-frame-failure-'))
          try {
            copyFileSync(join(root,'manifest.json'),join(temporary,'manifest.json'))
            mkdirSync(join(temporary,'assets'))
            source.assets=compileStoryboardAssets(temporary,source.boards,page.data.compiledRuntimeHash)
            expect((await fetch(previousUrl,{headers})).status).toBe(503)
            writeFileSync(join(temporary,board.stimulus.frames[0].asset),'<svg/>')
            expect((await fetch(previousUrl,{headers})).status).toBe(503)
            await save('CONFIRM_ASSET_FAILURE',node,failed)
          } finally {source.assets=original;rmSync(temporary,{recursive:true,force:true})}
          responses.push({sceneKey:node+'-RESPONSE',channelKey:field.fieldId,responseValue:text})
          continue
        }
        if (i) {await save('SKIP',node);continue}
        await save('VIEW_FRAME',node,{frameId:first.frameId})
        await save('PRESENTED',node,{renderMode:'ACCESSIBLE_TEXT'})
        await save('VIEW_FRAME',node,{frameId:first.frameId})
        await save('WRITE_FIELD',node,{fieldId:field.fieldId,text})
        await save('WRITE_FIELD',node,{fieldId:field.fieldId,text:'🙂'.repeat(Math.ceil(field.maxUtf16Length/2)+1)},422)
        const resume=await post(visit,{wave:'SINGLE',resume:true},randomUUID(),actor.headers)
        headers['X-Teacher-Launch-Context']=resume.data.modules[0].launchContextToken
        expect((await read(slot+'/native/draft',headers)).data).toMatchObject({currentNodeKey:node,renderMode:'ACCESSIBLE_TEXT',fields:{[field.fieldId]:text}})
        await save('CONTINUE',node,{},409)
        await save('CONTINUE',node,{skippedFieldIds:board.responseFields.slice(1).map(f=>f.id)})
        responses.push({sceneKey:node+'-RESPONSE',channelKey:field.fieldId,responseValue:text})
      }
      expect((await read(slot+'/delivery')).data.items[0].currentStage).toBe('END')
      const key=randomUUID(),body={expectedModuleRevision:revision,nativeFinal:{definitionHash:page.data.definitionHash,attemptEpoch,submissionId:randomUUID(),responses}}
      const submitted=await post(slot+'/submit',body,key,actor.headers)
      expect(submitted.status).toBe(200)
      expect((await post(slot+'/submit',body,key,actor.headers)).data).toEqual(submitted.data)
      const raw=await db.situationalRawSubmission.findUniqueOrThrow({where:{attemptId:child}})
      expect(raw.payloadHash).toBe(submitted.data.receipt.payloadHash)
      const payload=decryptUnifiedRuntimePayload<SituationalRawSubmissionPayloadV1>(raw.payloadEncrypted)
      expect(payload.responses.map(({sceneKey,channelKey,responseValue})=>({sceneKey,channelKey,responseValue}))).toEqual(responses)
      expect(payload.researchCapture?.unansweredReasons?.filter(r=>r.reason==='PARTICIPANT_SKIPPED')).toHaveLength(19)
      expect(payload.researchCapture?.unansweredReasons?.filter(r=>r.reason==='TECHNICAL_FAILURE')).toEqual(source.boards[5].responseFields.slice(1).map(f=>({
        nodeKey:source.boards[5].itemId+'-RESPONSE',channelKey:f.id,reason:'TECHNICAL_FAILURE'})))
      const row=await db.situationalAttempt.findUniqueOrThrow({where:{id:child}})
      const observation=decryptUnifiedRuntimePayload<StoryboardDraft>(row.teacherDraftCipher!)
      const affected=observation.items[source.boards[5].itemId]
      expect(affected.assetFailure).toMatchObject({source:'SERVER_ASSET_CHECK',causeCode:'DIGEST_MISMATCH',eventRef:expect.stringMatching(/^[0-9a-f-]{36}$/),frameId:source.boards[5].stimulus.frames[0].frameId})
      expect(affected.skippedFields).toEqual([])
      expect(observation.items[source.boards[0].itemId].views).toEqual(expect.arrayContaining([
        expect.objectContaining({renderMode:'STORYBOARD_SVG',frameId:source.boards[0].stimulus.frames[0].frameId,count:2}),
        expect.objectContaining({renderMode:'ACCESSIBLE_TEXT',frameId:source.boards[0].stimulus.frames[0].frameId,count:1})]))
      expect(decryptUnifiedRuntimePayload<{metrics:unknown[]}>(row.resultEncrypted!).metrics).toEqual([])
      await expect(db.situationalAttempt.update({where:{id:child},data:{teacherDraftCipher:'changed'}})).rejects.toThrow()
      const commands=await db.teacherStudyCommand.findMany({where:{studyId},select:{result:true}})
      expect(JSON.stringify(commands)).not.toContain(text)
      expect((await read(prefix+modules[1].moduleId+'/delivery')).status).toBe(200)
      expect((await fetch(previousUrl,{headers})).status).toBe(409)
      await post('/enrollments/'+actor.id+'/withdraw',{scope:'STOP_FUTURE',expectedRevision:1},randomUUID(),actor.headers)
      expect((await fetch(previousUrl,{headers})).status).toBe(403)
      await post('/enrollments/'+actor.id+'/withdraw',{scope:'DELETE_IDENTIFIABLE',expectedRevision:2},randomUUID(),actor.headers)
      expect(await db.situationalRawSubmission.findUnique({where:{attemptId:child}})).toBeNull()
    } finally {release=undefined}
  },90000)

  it.skipIf(!process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT).each(['core','deferred','dynamic'] as const)('seals three revisable B choice modules and finalizes the %s path', async mode => {
    const optionalModule = mode !== 'core', deferred = mode === 'deferred'
    const root = process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT!
    try {
      release = { publication: loadPublicationCatalog(root, 'B'), delivery: loadPracticeCatalog(root, 'B') }
      const { path } = await activeTeacherStudy({ ...draft, scenario: 'B', selectedModules: [...release.publication.required, ...(optionalModule ? ['B-DYN'] : []), ...(mode==='dynamic'?['B-CREATE','B-EXP']:[])] })
      const actor = await enrollVisit(path), other = await enrollVisit(path)
      const visit = '/enrollments/' + actor.id + '/attempts'
      const { attemptId, attemptEpoch, modules } = (await post(visit, { wave: 'SINGLE', resume: true }, randomUUID(), actor.headers)).data
      const prefix = '/attempts/' + attemptId + '/modules/'
      const read = async (path: string) => {
        const result = await fetch(origin + path, { headers: actor.headers })
        expect(result.status).toBe(200)
        return result.json()
      }
      expect(modules[0].moduleId).toBe('B-OBS')
      expect(modules.slice(1, 4).map((m: {moduleId: string}) => m.moduleId).sort()).toEqual(['B-EVID', 'B-GPK', 'B-SJT'])
      const receipts: { protocol: string; attemptId: string; submissionId: string; payloadHash: string }[] = []
      for (const { moduleId } of modules.slice(0, 4)) {
        const slot = prefix + moduleId
        let page = await read(slot + '/delivery')
        for (let i = 0; i < 32 && page.data.items[0].type !== 'MODULE_INSTRUCTION'; i++) {
          const confirmed = await post(slot + '/practice', { revision: page.revision, pageId: page.data.items[0].itemId, action: 'CONFIRM_PAGE' }, randomUUID(), actor.headers)
          expect(confirmed.status).toBe(200)
          page = await read(slot + '/delivery')
        }
        const { definitionHash } = page.data
        const entry = await post(slot + '/native/start', { revision: page.revision, pageId: page.data.items[0].itemId, instructionConfirm: 'ACKNOWLEDGED' }, randomUUID(), actor.headers)
        expect(entry.status).toBe(200)
        const child = entry.data.nativeAttemptId, headers = { ...actor.headers, 'X-Teacher-Launch-Context': entry.data.launchContextToken }
        const responses = [{ sceneKey: moduleId + '-ENTRY', channelKey: 'instruction_confirm', responseValue: 'ACKNOWLEDGED' }]
        let revision = 1
        const save = async (action: string, nodeKey: string, more: Record<string, unknown> = {}) => {
          const result = await post(slot + '/native/draft', { action, nodeKey, revision, ...more }, randomUUID(), headers, 'PATCH')
          expect(result.status).toBe(200)
          revision = result.data.nativeDraftRevision
        }
        const fixed = release.delivery.slots.get(moduleId)!.fixed
        const count = fixed?.source.items.length ?? 6
        for (let i = 0; i < count; i++) {
          const screen = (await read(slot + '/delivery')).data.items[0], node = screen.itemId
          await save('PRESENTED', node, fixed ? {} : { renderMode: 'ACCESSIBLE_TEXT' })
          if (!fixed || i > 0 || moduleId === 'B-GPK') { await save('SKIP', node); continue }
          let answer = 'UNABLE_TO_JUDGE'
          if (moduleId === 'B-EVID') {
            const back = async () => save('BACK', fixed.source.items[1].itemId)
            await save('SELECT', node, { optionId: screen.options[0].optionId })
            await save('CONFIDENCE', node, { value: 75 })
            await save('CONTINUE', node)
            await back()
            await save('PRESENTED', node)
            await save('SELECT', node, { optionId: screen.options[1].optionId })
            await save('CONFIDENCE', node, { value: 75 })
            await save('CONTINUE', node)
            await back()
            await save('SELECT', node, { optionId: screen.options[0].optionId })
            await save('CONTINUE', node)
            await back()
            await save('SKIP', node)
            await back()
            answer = 'DONT_KNOW'
          }
          await save('SELECT', node, { optionId: answer })
          responses.push({ sceneKey: node, channelKey: 'answer', responseValue: answer })
          if (moduleId === 'B-EVID') {
            await save('CONFIDENCE', node, { value: 50 })
            responses.push({ sceneKey: node, channelKey: 'confidence', responseValue: 'c50' })
          }
          await save('CONTINUE', node)
        }
        const recovered=(await (await fetch(origin+slot+'/native/draft',{headers})).json()).data
        expect(recovered.confirmedResponses).toEqual(responses)
        const key = randomUUID(), nativeFinal = { submissionId: randomUUID(), definitionHash, attemptEpoch, responses:recovered.confirmedResponses }
        const body = { expectedModuleRevision: revision, nativeFinal }
        if (moduleId === 'B-EVID') {
          const stale = responses.map(row => row.channelKey === 'answer' ? { ...row, responseRevision: 1 } : row)
          const bad = await post(slot + '/submit', { ...body, nativeFinal: { ...nativeFinal, responses: stale } }, randomUUID(), actor.headers)
          expect(bad).toMatchObject({ status: 409, error: { code: 'NATIVE_FINAL_CONFLICT' } })
          expect((await post(slot + '/submit', body, key, other.headers)).status).toBe(403)
          expect(await db.situationalRawSubmission.findUnique({ where: { attemptId: child } })).toBeNull()
        }
        const submitted = await post(slot + '/submit', body, key, actor.headers)
        expect(submitted.status).toBe(200)
        expect((await post(slot + '/submit', body, key, actor.headers)).data).toEqual(submitted.data)
        receipts.push(submitted.data.receipt)
        if (!fixed) continue
        const raw = await db.situationalRawSubmission.findUniqueOrThrow({ where: { attemptId: child } })
        expect(raw.payloadHash).toBe(submitted.data.receipt.payloadHash)
        const payload = decryptUnifiedRuntimePayload<SituationalRawSubmissionPayloadV1>(raw.payloadEncrypted)
        const capture = payload.researchCapture!, facts = factsFromNativeChoices(fixed.source, payload)
        expect(capture.events.filter(e => e.type === 'NODE_EXPOSED')).toHaveLength(count + 1)
        expect(capture.unansweredReasons).toHaveLength(moduleId === 'B-GPK' ? count : count - 1)
        if (moduleId !== 'B-EVID') {
          expect(facts.groups[0]).toMatchObject({ validCount: 0, earned: null, displayable: false })
          if (moduleId === 'B-SJT') expect(facts.results[0]).toMatchObject({ status: 'DONT_KNOW', score: null })
          continue
        }
        const node = fixed.source.items[0].itemId
        expect(facts.groups[0]).toMatchObject({ validCount: 1, earned: 0, displayable: false })
        expect(facts.confidence).toMatchObject({ pairedCount: 1, brier: 0.25 })
        expect(payload.responses.filter(r => r.sceneKey === node)).toEqual([
          expect.objectContaining({ channelKey: 'answer', responseRevision: 4, responseValue: 'DONT_KNOW' }),
          expect.objectContaining({ channelKey: 'confidence', responseRevision: 3, responseValue: 'c50' }),
        ])
        const history = capture.events.filter(e => e.nodeKey === node && e.channelKey)
        expect(history.map(e => [e.type, e.channelKey])).toEqual([
          ['RESPONSE_FIRST_COMMITTED', 'answer'], ['RESPONSE_FIRST_COMMITTED', 'confidence'],
          ['RESPONSE_CHANGED', 'answer'], ['RESPONSE_INVALIDATED', 'confidence'],
          ['RESPONSE_CHANGED', 'confidence'], ['RESPONSE_CHANGED', 'answer'], ['RESPONSE_INVALIDATED', 'confidence'],
          ['RESPONSE_INVALIDATED', 'answer'], ['RESPONSE_CHANGED', 'answer'], ['RESPONSE_CHANGED', 'confidence'],
        ])
        expect(history[4]).toMatchObject({ responseValue: 'c75', responseRevision: 2 })
        expect(history[4].relativeTimeMs).toBe(history[2].relativeTimeMs)
        const evidence = { definition: fixed.definition, definitionHash, assignment: deriveSituationalAssignment(fixed.definition, child, definitionHash), responses: payload.responses, capture }
        expect(() => validateSituationalResearchCapture(evidence)).toThrow()
        for (const [target, patch] of [[history[0], { type: 'RESPONSE_CHANGED' }], [history[8], { responseRevision: 1 }]] as const) {
          const events = capture.events.map(e => e === target ? { ...e, ...patch } : e)
          expect(() => validateSituationalResearchCapture({ ...evidence, capture: { ...capture, events } }, 'TEACHER_B_FIXED_V1')).toThrow()
        }
      }
      if (optionalModule) expect((await read(prefix + 'B-DYN/delivery')).data.items).toHaveLength(1)
      if (mode === 'dynamic') {
        const dyn = prefix + 'B-DYN', compiled = release.delivery.slots.get('B-DYN')!.dynamic!
        const cases = loadTeacherBank(root,'B').dynamicCases
        let page = await read(dyn+'/delivery')
        for (let i=0; i<24 && page.data.items[0].type !== 'MODULE_INSTRUCTION'; i++) {
          expect((await post(dyn+'/practice',{revision:page.revision,pageId:page.data.items[0].itemId,action:'CONFIRM_PAGE'},randomUUID(),actor.headers)).status).toBe(200)
          page = await read(dyn+'/delivery')
        }
        const entry = await post(dyn+'/native/start',{revision:page.revision,pageId:page.data.items[0].itemId,instructionConfirm:'ACKNOWLEDGED'},randomUUID(),actor.headers)
        expect(entry.status).toBe(200)
        let revision = 1
        const headers = {...actor.headers,'X-Teacher-Launch-Context':entry.data.launchContextToken}, child=entry.data.nativeAttemptId
        const save = async (action:string,nodeKey:string,more:Record<string,unknown>={},expected=200) => {
          const result = await post(dyn+'/native/draft',{revision,action,nodeKey,...more},randomUUID(),headers,'PATCH')
          expect(result.status).toBe(expected)
          if (result.status===200) revision=result.data.nativeDraftRevision
          return result
        }
        const responses = [{sceneKey:'B-DYN-ENTRY',channelKey:'instruction_confirm',responseValue:'ACKNOWLEDGED'}]
        const nativeFinal = {attemptEpoch,definitionHash:page.data.definitionHash,submissionId:randomUUID(),responses}
        expect((await post(dyn+'/submit',{expectedModuleRevision:revision,nativeFinal},randomUUID(),actor.headers)).error.code).toBe('MODULES_PENDING')
        const rounds=cases[0].stimulus.rounds, first=rounds[0], selected=first.actions[1]
        const screen=async()=>(await read(dyn+'/delivery')).data.items[0]
        const initial=await screen()
        expect(initial).toMatchObject({itemId:cases[0].itemId,currentStage:first.nodeId,unlockedTeachingText:''})
        expect(initial.stimulusText).toContain(first.commonEvidence)
        expect(JSON.stringify(initial)).not.toContain(selected.consequence)
        expect(JSON.stringify(initial)).not.toContain(rounds[1].commonEvidence)
        await save('PRESENTED',rounds[1].nodeId,{},409)
        await save('SELECT',first.nodeId,{optionId:first.actions[0].optionId},409)
        await save('PRESENTED',first.nodeId)
        await save('SELECT',first.nodeId,{optionId:first.actions[0].optionId})
        await save('SELECT',first.nodeId,{optionId:selected.optionId})
        const checkpoint={revision:(await read('/attempts/'+attemptId)).revision,currentModuleId:'B-DYN',currentNodeKey:first.nodeId,nativeDraftRevision:revision}
        expect((await post('/attempts/'+attemptId+'/checkpoint',{...checkpoint,currentNodeKey:rounds[1].nodeId},randomUUID(),actor.headers,'PATCH')).error.code).toBe('STAGE_LOCKED')
        expect((await post('/attempts/'+attemptId+'/checkpoint',checkpoint,randomUUID(),actor.headers,'PATCH')).status).toBe(200)
        expect((await screen()).unlockedTeachingText).toBe('')
        const key=randomUUID(), confirm={revision,action:'CONTINUE',nodeKey:first.nodeId}
        const submitted=await post(dyn+'/native/draft',confirm,key,headers,'PATCH')
        expect(submitted.status).toBe(200)
        revision=submitted.data.nativeDraftRevision
        expect((await post(dyn+'/native/draft',confirm,key,headers,'PATCH')).data).toEqual(submitted.data)
        responses.push({sceneKey:first.nodeId,channelKey:'action',responseValue:selected.optionId})
        const consequence=(await screen()).currentStage
        expect((await screen()).unlockedTeachingText).toBe(selected.consequence)
        expect(JSON.stringify(await screen())).not.toContain(rounds[1].commonEvidence)
        await save('SELECT',first.nodeId,{optionId:first.actions[0].optionId},409)
        await save('CONTINUE',consequence,{},409)
        const resume=await post(visit,{wave:'SINGLE',resume:true},randomUUID(),actor.headers)
        headers['X-Teacher-Launch-Context']=resume.data.modules.find((m:{moduleId:string})=>m.moduleId==='B-DYN').launchContextToken
        const restored=await fetch(origin+dyn+'/native/draft',{headers})
        expect((await restored.json()).data).toMatchObject({currentNodeKey:consequence,presented:false,optionId:null,confirmedResponses:responses})
        await save('PRESENTED',consequence)
        await save('CONTINUE',consequence)
        responses.push({sceneKey:consequence,channelKey:'continue',responseValue:'CONTINUE'})
        expect((await screen()).stimulusText).toContain(rounds[1].commonEvidence)
        await save('PRESENTED',rounds[1].nodeId)
        await save('SELECT',rounds[1].nodeId,{optionId:'DONT_KNOW'})
        await save('CONTINUE',rounds[1].nodeId)
        responses.push({sceneKey:rounds[1].nodeId,channelKey:'action',responseValue:'DONT_KNOW'})
        await save('PRESENTED',rounds[2].nodeId)
        await save('SKIP',rounds[2].nodeId)
        responses.push({sceneKey:rounds[2].nodeId,channelKey:'action',responseValue:'SKIPPED'})
        const last=cases[1].stimulus.rounds[0].nodeId
        await save('PRESENTED',last)
        await save('STOP_CASE',last)
        responses.push({sceneKey:last,channelKey:'action',responseValue:'STOPPED'})
        expect((await screen()).type).toBe('MODULE_END')
        // Discard local answers; a new client receives only the authenticated reached path.
        responses.length=0
        const fresh=await post(visit,{wave:'SINGLE',resume:true},randomUUID(),actor.headers)
        const restoredHeaders={...actor.headers,'X-Teacher-Launch-Context':fresh.data.modules.find((m:{moduleId:string})=>m.moduleId==='B-DYN').launchContextToken}
        expect((await fetch(origin+dyn+'/native/draft',{headers:{...other.headers,'X-Teacher-Launch-Context':restoredHeaders['X-Teacher-Launch-Context']}})).status).toBe(403)
        const recovered=(await (await fetch(origin+dyn+'/native/draft',{headers:restoredHeaders})).json()).data
        const restoredPage=await read(dyn+'/delivery')
        const body={expectedModuleRevision:recovered.nativeDraftRevision,nativeFinal:{attemptEpoch:fresh.data.attemptEpoch,definitionHash:restoredPage.data.definitionHash,
          submissionId:randomUUID(),responses:recovered.confirmedResponses}}, submitKey=randomUUID()
        for (const response of recovered.confirmedResponses) expect(Object.keys(response).sort()).toEqual(['channelKey','responseValue','sceneKey'])
        expect(recovered.currentStage).toBe('END')
        expect(recovered.confirmedResponses).toHaveLength(6)
        const replaced=body.nativeFinal.responses.map((r:{sceneKey:string;channelKey:string;responseValue:string})=>r.sceneKey===first.nodeId?{...r,responseValue:first.actions[0].optionId}:r)
        expect((await post(dyn+'/submit',{...body,nativeFinal:{...body.nativeFinal,responses:replaced}},randomUUID(),actor.headers)).error.code).toBe('NATIVE_FINAL_CONFLICT')
        const done=await post(dyn+'/submit',body,submitKey,actor.headers)
        expect(done.status).toBe(200)
        expect((await post(dyn+'/submit',body,submitKey,actor.headers)).data).toEqual(done.data)
        const raw=await db.situationalRawSubmission.findUniqueOrThrow({where:{attemptId:child}})
        const payload=decryptUnifiedRuntimePayload<SituationalRawSubmissionPayloadV1>(raw.payloadEncrypted)
        const facts=compiled.factsFromFinal({id:child,attemptEpoch},payload)
        expect(facts[0]).toMatchObject({validRounds:1,roundScores:[selected.score,null,null]})
        expect(facts[1]).toMatchObject({stoppedAt:last,validRounds:0,roundScores:[null,null,null]})
        expect(facts[1].rounds.map(r=>r.status)).toEqual(['STOPPED','NOT_REACHED','NOT_REACHED'])
        expect(payload.researchCapture?.events.filter(e=>e.type==='NODE_EXPOSED').map(e=>e.nodeKey)).toEqual(recovered.confirmedResponses.map((r:{sceneKey:string})=>r.sceneKey))
        receipts.push(done.data.receipt)
      }
      if (mode==='dynamic') {
        type Field={id:string;prompt?:string;maxLength:number}
        type WorkItem={moduleId:string;itemId:string;stem:string;stimulus:string|{audience:string;material:string;optionalDrawing:string;responseMode:string};
          responseFields?:Field[];stages?:{stageId:string;text?:string;fields?:Field[]}[];rubric:{anchors:Record<string,string>}[]}
        const bank=JSON.parse(readFileSync(join(root,'seeds/B_bank.json'),'utf8')) as {items:WorkItem[];modules:{moduleId:string;targetMinutes:number}[]}
        for (const moduleId of ['B-CREATE','B-EXP']) {
          const slot=prefix+moduleId,items=bank.items.filter(i=>i.moduleId===moduleId)
          const entry=await read(slot+'/delivery')
          expect(entry.data.items[0]).toMatchObject({type:'MODULE_INSTRUCTION',stimulusText:expect.stringContaining(String(bank.modules.find(m=>m.moduleId===moduleId)!.targetMinutes))})
          const launch=await post(slot+'/native/start',{revision:entry.revision,pageId:moduleId+'-ENTRY',instructionConfirm:'ACKNOWLEDGED'},randomUUID(),actor.headers)
          expect(launch.status).toBe(200)
          const proof={...actor.headers,'X-Teacher-Launch-Context':launch.data.launchContextToken}
          const recover=async()=>{
            const response=await fetch(origin+slot+'/native/draft',{headers:proof})
            expect(response.status).toBe(200)
            return (await response.json()).data
          }
          const responses=[{sceneKey:moduleId+'-ENTRY',channelKey:'instruction_confirm',responseValue:'ACKNOWLEDGED'}]
          let revision=1
          const save=async(action:string,nodeKey:string,extra:Record<string,unknown>={},status=200)=>{
            const result=await post(slot+'/native/draft',{action,nodeKey,revision,...extra},randomUUID(),proof,'PATCH')
            expect(result.status).toBe(status)
            if (status===200) {
              expect(result.data.draftHash).toEqual(expect.any(String))
              revision=result.data.nativeDraftRevision
            }
            return result.data
          }
          for (const [index,item] of items.entries()) {
            const stages=item.stages??[{stageId:'RESPONSE',fields:item.responseFields!}]
            const feedback=stages.find(s=>s.stageId==='FEEDBACK')?.text
            let original=''
            for (const stage of stages) {
              const screen=(await read(slot+'/delivery')).data.items[0],node=item.itemId+'-'+stage.stageId
              expect(screen).toMatchObject({itemId:node,currentStage:stage.stageId,options:[]})
              expect(JSON.stringify(screen)).not.toContain(item.rubric[0].anchors['3'])
              if (stage.stageId==='FEEDBACK') {
                expect(screen.unlockedTeachingText).toBe(feedback)
                await save('READ_FEEDBACK',node,{},409)
                const delivered=async()=>{
                  const reply=await fetch(origin+slot+'/delivery',{headers:actor.headers})
                  expect(reply.status).toBe(200)
                  const text=(await reply.json()).data.items[0].unlockedTeachingText
                  const deliveryRef=reply.headers.get('X-Teacher-Feedback-Delivery')
                  expect(deliveryRef).toMatch(/^[a-f0-9]{64}$/)
                  return {deliveryRef,feedbackHash:createHash('sha256').update(text).digest('hex')}
                }
                await save('PRESENTED',node,{},409)
                const first=await delivered()
                await save('PRESENTED',node,{...first,feedbackHash:'0'.repeat(64)},409)
                await save('PRESENTED',node,{...first,deliveryRef:'0'.repeat(64)},409)
                await save('PRESENTED',node,first)
                await save('REPORT_DISPLAY_FAILURE',node)
                await save('PRESENTED',node,first,409)
                expect(await recover()).toMatchObject({needsRedisplay:true,presented:false})
                await save('READ_FEEDBACK',node,{},409)
                const resumed=await post(visit,{wave:'SINGLE',resume:true},randomUUID(),actor.headers)
                proof['X-Teacher-Launch-Context']=resumed.data.modules.find((m:{moduleId:string})=>m.moduleId===moduleId).launchContextToken
                expect((await read(slot+'/delivery')).data.items[0].unlockedTeachingText).toBe(feedback)
                const fresh=await delivered()
                expect(fresh.deliveryRef).not.toEqual(first.deliveryRef)
                await save('PRESENTED',node,fresh)
                await save('READ_FEEDBACK',node)
                responses.push({sceneKey:node,channelKey:'feedback_confirm',responseValue:'ACKNOWLEDGED'})
                continue
              }
              if (stage.stageId==='INITIAL') {
                expect(JSON.stringify(screen)).not.toContain(feedback)
                await save('READ_FEEDBACK',item.itemId+'-FEEDBACK',{},409)
              }
              if (stage.stageId==='REVISION') {
                expect(screen.unlockedTeachingText).toBe(feedback)
                if (original) expect(screen.stimulusText).toContain(original)
                await save('WRITE_FIELD',item.itemId+'-INITIAL',{fieldId:'alternatives',text:'覆写初稿'},409)
              }
              if (typeof item.stimulus==='object') {
                expect(item.stimulus.responseMode).toBe('TYPED_TEXT')
                for (const material of [item.stimulus.audience,item.stimulus.material,item.stimulus.optionalDrawing])
                  expect(screen.stimulusText.includes(material)).toBe(true)
              }
              expect(screen.responseFields.map((f:{fieldId:string;maxUtf16Length:number})=>[f.fieldId,f.maxUtf16Length])).toEqual(stage.fields!.map(f=>[f.id,f.maxLength]))
              await save('PRESENTED',node)
              await save('CONFIRM_WORK',node,{},409)
              const field=stage.fields![0],text='🙂'.repeat(field.maxLength/2)
              const ack=await save('WRITE_FIELD',node,{fieldId:field.id,text})
              await save('WRITE_FIELD',node,{fieldId:field.id,text:text+'x'},422)
              expect(await recover()).toMatchObject({fields:{[field.id]:text},draftHash:ack.draftHash,nativeDraftRevision:revision})
              if (index===1) {await save('SKIP',node);continue}
              const value=stage.stageId==='REVISION'?'  合成修订原文  ':text
              if (stage.stageId==='INITIAL') original=value
              if (value!==text) await save('WRITE_FIELD',node,{fieldId:field.id,text:value})
              await save('CONFIRM_WORK',node,{skippedFieldIds:stage.fields!.slice(1).map(f=>f.id)})
              responses.push({sceneKey:node,channelKey:field.id,responseValue:value})
            }
          }
          expect((await fetch(origin+slot+'/native/draft',{headers:{...other.headers,'X-Teacher-Launch-Context':proof['X-Teacher-Launch-Context']}})).status).toBe(403)
          expect((await fetch(origin+slot+'/native/draft',{headers:{Cookie:cookie}})).status).toBe(403)
          const end=await recover()
          expect(end).toMatchObject({currentStage:'END',confirmedResponses:responses})
          const body={expectedModuleRevision:revision,nativeFinal:{attemptEpoch,definitionHash:entry.data.definitionHash,submissionId:randomUUID(),responses:end.confirmedResponses}}
          const key=randomUUID(),result=await post(slot+'/submit',body,key,actor.headers)
          expect(result.status).toBe(200)
          expect((await post(slot+'/submit',body,key,actor.headers)).data).toEqual(result.data)
          const raw=await db.situationalRawSubmission.findUniqueOrThrow({where:{attemptId:launch.data.nativeAttemptId}})
          const payload=decryptUnifiedRuntimePayload<SituationalRawSubmissionPayloadV1>(raw.payloadEncrypted)
          expect(payload.responses.map(({sceneKey,channelKey,responseValue})=>({sceneKey,channelKey,responseValue}))).toEqual(responses)
          expect(payload.researchCapture!.unansweredReasons).toHaveLength(moduleId==='B-CREATE'?6:5)
          const row=await db.situationalAttempt.findUniqueOrThrow({where:{id:launch.data.nativeAttemptId}})
          expect(decryptUnifiedRuntimePayload<{metrics:unknown[]}>(row.resultEncrypted!).metrics).toEqual([])
          if (moduleId==='B-CREATE') {
            const process=readWrittenDraft(row)
            for (const item of items) {
              const feedback=process.steps.find(s=>s.nodeKey===item.itemId+'-FEEDBACK')!,revision=process.steps.find(s=>s.nodeKey===item.itemId+'-REVISION')!
              expect(feedback.feedbackHash).toBe(createHash('sha256').update(item.stages![1].text!).digest('hex'))
              expect(feedback.displayFailure?.count).toBe(1)
              expect(feedback.presentedAt>feedback.displayFailure!.lastAt).toBe(true)
              expect(feedback.presentedAt<revision.presentedAt).toBe(true)
            }
          }
          receipts.push(result.data.receipt)
        }
      }
      const parent = '/attempts/' + attemptId, expectedRevision = (await read(parent)).revision, key = randomUUID()
      receipts.length=0
      expect((await fetch(origin+parent+'/receipts',{headers:other.headers})).status).toBe(403)
      expect((await fetch(origin+parent+'/receipts',{headers:{Cookie:cookie}})).status).toBe(403)
      const restoredReceipts=await read(parent+'/receipts')
      expect(restoredReceipts.revision).toBe(expectedRevision)
      receipts.push(...restoredReceipts.data.receiptRefs)
      expect(receipts).toHaveLength(mode==='dynamic'?7:4)
      const input = { receiptRefs: [...receipts].reverse(), expectedRevision, finalizeIncomplete: false }
      const finalize = (body: unknown) => post(parent + '/finalize', body, key, actor.headers)
      for (const invalid of [[...receipts,receipts[0]], receipts.slice(1), receipts.map((r,i) => i ? r : {...r,submissionId:randomUUID()}),
        receipts.map((r,i)=>({...r,attemptId:receipts[(i+1)%receipts.length].attemptId}))]) {
        expect((await finalize({...input,receiptRefs:invalid})).error.code).toBe('NATIVE_RECEIPT_CONFLICT')
      }
      if (deferred) expect((await finalize(input)).error.code).toBe('MODULES_PENDING')
      const body = {...input,finalizeIncomplete:deferred}
      const pending = await finalize(body)
      expect(pending.status).toBe(202)
      expect((await finalize({...body,receiptRefs:receipts})).data).toEqual(pending.data)
      const {snapshot,snapshotHash} = await db.teacherReportJob.findUniqueOrThrow({where:{id:pending.data.reportJobId}})
      expect((await db.teacherAttempt.findUniqueOrThrow({where:{id:attemptId}})).snapshotHash).toBe(snapshotHash)
      expect(snapshot).toMatchObject({incomplete:deferred,modules:expect.arrayContaining(receipts.map(r=>expect.objectContaining({
        state:'SUBMITTED',receipt:expect.objectContaining({...r,canonicalResultHash:expect.stringMatching(/^[a-f0-9]{64}$/)})})))})
      if (deferred) expect(snapshot).toMatchObject({modules:expect.arrayContaining([expect.objectContaining({moduleId:'B-DYN',state:'NOT_REACHED',receipt:null})])})
      expect((await fetch(origin+prefix+(optionalModule?'B-DYN':'B-OBS')+'/delivery',{headers:actor.headers})).status).toBe(409)
    } finally { release = undefined }
  }, 90000)

  it('rolls activation back when its project scope expires while waiting for approval',async() => {
    const created = await post('/studies',draft)
    const id = created.data.studyId, path='/studies/'+id
    const hash=(await post(path+'/validate',{})).data.manifestHash
    await db.teacherProjectScope.update({where:{projectId},data:{canPublish:true}})
    const approval=await db.teacherStudyApproval.create({data:{id:randomUUID(),studyId:id,recordRef:'synthetic',contactRef:'test-contact',manifestHash:hash}})
    let pending: ReturnType<typeof post> | undefined
    try {
      await db.$transaction(async tx => {
        const [blocker]=await tx.$queryRaw<{pid:number}[]>`SELECT pg_backend_pid() AS pid FROM teacher_study_approvals WHERE id=${approval.id}::uuid FOR UPDATE`
        await db.$executeRaw`UPDATE teacher_project_scopes SET valid_until=clock_timestamp()+interval '1.5 seconds' WHERE project_id=${projectId}`
        pending=post(path+'/activate',{expectedManifestHash:hash,approvalRecordRef:'synthetic',participantContactRef:'test-contact'})
        let waiting=false
        for (let n=0;n<100 && !waiting;n++) {
          const [observed]=await tx.$queryRaw<{waiting:boolean}[]>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity a WHERE ${blocker.pid}::int=ANY(pg_blocking_pids(a.pid))) AS waiting`
          waiting=observed.waiting
          if (!waiting) await new Promise(resolve=>setTimeout(resolve,10))
        }
        expect(waiting).toBe(true)
        await tx.$queryRaw`SELECT 1 FROM pg_sleep(1.6)`
      })
      expect((await pending!).status).toBe(403)
      expect(await db.teacherManifest.count({where:{studyId:id}})).toBe(0)
      expect((await db.teacherStudy.findUniqueOrThrow({where:{id}})).status).toBe('DRAFT')
    } finally {
      if (pending) await pending
      await db.teacherProjectScope.update({where:{projectId},data:{validUntil:null}})
    }
  })
  it('activates once only for the exact project approval, manifest, contact, role and revision',async() => {
    const created = await post('/studies',draft)
    expect(created.status).toBe(201)
    const id = created.data.studyId, path='/studies/'+id
    const preview = await post(path+'/validate',{})
    expect(preview.data.blockingErrors).toEqual([])
    const hash=preview.data.manifestHash
    const activate={expectedManifestHash:hash,approvalRecordRef:'approval',participantContactRef:'contact'}
    await db.teacherProjectScope.update({where:{projectId},data:{canPublish:false}})
    expect((await post(path+'/activate',activate)).status).toBe(403)
    await db.teacherProjectScope.update({where:{projectId},data:{canPublish:true}})
    expect((await post(path+'/activate',activate)).error).toMatchObject({code:'PUBLICATION_NOT_READY',fieldErrors:[{code:'APPROVAL_UNAVAILABLE'}]})
    await db.teacherStudyApproval.create({data:{id:randomUUID(),studyId:id,recordRef:'approval',contactRef:'contact',manifestHash:hash}})
    expect((await post(path+'/activate',{...activate,participantContactRef:'other'})).error.code).toBe('PUBLICATION_NOT_READY')
    expect((await post(path+'/activate',{...activate,expectedManifestHash:'0'.repeat(64)})).error.code).toBe('MANIFEST_CONFLICT')
    expect((await post(path+'/activate',activate,randomUUID(),{'If-Match':'2'})).error.code).toBe('REVISION_CONFLICT')
    const key=randomUUID()
    const [a,b] = await Promise.all([post(path+'/activate',activate,key),post(path+'/activate',activate,key)])
    expect([a.status,b.status]).toEqual([200,200])
    expect(a.data).toEqual(b.data)
    expect(a.revision).toBe(2)
    expect((await post(path+'/activate',activate)).error.code).toBe('STATE_CONFLICT')
    const manifest=await db.teacherManifest.findUniqueOrThrow({where:{studyId:id}})
    expect(manifest.payload).toEqual(preview.data.frozenManifestPreview)
    expect(manifest.publicationTerms).toMatchObject({draft,specVersion:'1.0.0',wavePlan:{rules:catalog.wavePlan}})
    await expect(db.teacherManifest.update({where:{id:manifest.id},data:{manifestHash:'b'.repeat(64)}})).rejects.toThrow()
    await expect(db.teacherManifest.delete({where:{id:manifest.id}})).rejects.toThrow()
  })
})
