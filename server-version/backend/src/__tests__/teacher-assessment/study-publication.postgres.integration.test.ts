import { randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma as db } from '../../config/database'
import { csrfProtection } from '../../middleware/csrf'
import { teacherApiPath, teacherRequest, teacherStudyRoutes } from '../../modules/teacher-assessment/study.routes'
import { generateToken } from '../../utils/jwt'
import { catalog, draft, digest } from './publication-fixture'

const url = process.env.TEACHER_STUDY_TEST_DATABASE_URL
describe.skipIf(!url)('teacher study publication through Survey HTTP and PostgreSQL',() => {
  let server: Server, origin: string, ownerId: string, projectId: string, organizationId: string, cookie: string
  const csrf = randomUUID()
  beforeAll(async() => {
    if (url !== process.env.DATABASE_URL) throw new Error('Explicit teacher integration database must match the application database')
    const user = await db.user.create({data:{username:'teacher-study-'+randomUUID(),accountDomain:'SURVEY',passwordHash:'synthetic-only'}})
    ownerId = user.id
    const login = 'r'+randomUUID().replace(/-/g,'').slice(0,18)
    await db.surveyAccount.create({data:{userId:ownerId,loginName:login,normalizedLogin:login}})
    await db.surveyResearcherGrant.create({data:{userId:ownerId,status:'ACTIVE',grantedBy:ownerId}})
    await db.surveyMfaCredential.create({data:{userId:ownerId,enabled:true,secretCipher:'synthetic-only'}})
    projectId = randomUUID()
    await db.surveyProject.create({data:{id:projectId,ownerUserId:ownerId,title:'Synthetic teacher study',collectionMode:'SINGLE_UNLINKED'}})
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
    app.use(teacherApiPath,teacherStudyRoutes(() => catalog))
    server = createServer(app)
    await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve))
    origin = 'http://127.0.0.1:'+(server.address() as {port:number}).port+teacherApiPath
  })
  afterAll(async() => {
    if (server) await new Promise<void>(resolve => server.close(() => resolve()))
    await db.$disconnect()
  })
  async function post(path:string,body:unknown,key:string=randomUUID(),headers:Record<string,string>={}) {
    const result = await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie,
      'X-CSRF-Token':csrf,'Idempotency-Key':key,'X-Survey-Project-Id':projectId,...headers},body:JSON.stringify(body)})
    return {status:result.status,...await result.json()}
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
