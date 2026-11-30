import express from 'express'
import type { Server } from 'node:http'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ParentPortalError } from '../../modules/parent-portal/contracts'

const state = vi.hoisted(() => ({
  config: { campusParentReportEnabled: true, uploadDir: '/tmp/campus-report-routes' },
  parent: {
    children: vi.fn(), reports: vi.fn(), readReport: vi.fn(),
    studentReportOptions: vi.fn(), reportConsentPreview: vi.fn(),
    acceptReportConsent: vi.fn(), grantReport: vi.fn(), revokeReport: vi.fn(),
    disclosureConsents: vi.fn(),
  },
  publisher: { list: vi.fn(), templates: vi.fn(), preview: vi.fn(), publish: vi.fn() },
  studentStatus: vi.fn(),
  participant: { list: vi.fn(), read: vi.fn() },
  professional: { list: vi.fn(), read: vi.fn(), cognitiveAbility: vi.fn() },
  respondentSummary: vi.fn(),
  group: {catalog:vi.fn(),sources:vi.fn(),tools:vi.fn(),history:vi.fn(),generate:vi.fn(),read:vi.fn()},
  protectedStudio: {catalog:vi.fn(),generate:vi.fn()},
  longitudinal: {catalog:vi.fn(),sources:vi.fn(),generate:vi.fn()},
  groupManager:vi.fn(),
  groupPlan:{catalog:vi.fn(),generate:vi.fn(),read:vi.fn()},
  groupLongitudinal: {catalog:vi.fn(),generate:vi.fn()},
}))
vi.mock('../../config', () => ({ config: state.config }))
vi.mock('../../modules/parent-portal/service', () => ({ parentPortalService: state.parent }))
vi.mock('../../modules/campus/parent.service',()=>({readCampusParentLinks:async()=>({list:[]})}))
vi.mock('../../modules/parent-portal/publisher', () => ({ parentPublisher: state.publisher }))
vi.mock('../../modules/campus/admission.service', () => ({ readCampusStudentStatus: state.studentStatus }))
vi.mock('../../modules/reporting/participantService', () => ({
  listParticipantLongitudinal: state.participant.list,
  readParticipantLongitudinal: state.participant.read,
}))
vi.mock('../../modules/reporting/respondentSummary', () => ({ readRespondentRunSummary: state.respondentSummary }))
vi.mock('../../modules/campus/student-feedback', () => ({ readCampusStudentFeedback: state.respondentSummary }))
vi.mock('../../modules/campus/group-longitudinal-plan.service',()=>({schoolPlanGroupCatalog:state.groupPlan.catalog,generateSchoolPlanGroup:state.groupPlan.generate,readSchoolPlanGroup:state.groupPlan.read}))
vi.mock('../../modules/campus/group-reports',()=>({
  requireCampusGroupManager:state.groupManager,
  listCampusGroupReportCatalog:state.group.catalog,
  listCampusGroupReportSources:state.group.sources,
  listCampusGroupReportTools:state.group.tools,
  listCampusGroupReportHistory:state.group.history,
  generateCampusGroupReport:state.group.generate,
  readCampusGroupReport:state.group.read,
}))
vi.mock('../../modules/campus/group-longitudinal-studio',()=>({
  listCampusGroupLongitudinalCatalog:state.groupLongitudinal.catalog,
  generateCampusFixedGroupLongitudinal:state.groupLongitudinal.generate,
}))
vi.mock('../../modules/campus/individual-longitudinal-studio',()=>({
  listCampusIndividualLongitudinalCatalog:state.longitudinal.catalog,
  listCampusIndividualLongitudinalSources:state.longitudinal.sources,
  generateCampusIndividualLongitudinal:state.longitudinal.generate,
}))
vi.mock('../../modules/campus/protected-report-studio',()=>({
  listCampusProtectedReportCatalog:state.protectedStudio.catalog,
  generateCampusProtectedReport:state.protectedStudio.generate,
}))
vi.mock('../../modules/campus/professional-reports', () => ({
  listCampusProfessionalReports: state.professional.list,
  readCampusProfessionalReport: state.professional.read,
}))
vi.mock('../../modules/cognitive-ability/report/school-report', async importOriginal => ({
  ...await importOriginal<typeof import('../../modules/cognitive-ability/report/school-report')>(),
  listCampusCognitiveAbilityProfessionalReports: state.professional.cognitiveAbility,
}))
vi.mock('../../middleware/auth', () => ({
  authenticateSchool: (req: any, res: any, next: any) => {
    if (!req.headers['x-school-user']) return res.status(401).json({ code: 401, data: null })
    req.user = { userId: req.headers['x-school-user'], role: req.headers['x-school-role'] ?? 'PARENT', accountDomain: 'SCHOOL', platformRole: 'STANDARD' }
    next()
  },
}))
vi.mock('../../modules/campus/mfa.middleware', () => ({
  requireRecentSchoolMfa: (req: any, res: any, next: any) => {
    if (req.headers['x-recent-school-mfa'] !== 'true') return res.status(403).json({ code: 403, data: null })
    next()
  },
}))
vi.mock('../../middleware/redisRateLimit', () => ({
  createRedisRateLimiter: () => (_req: any, _res: any, next: any) => next(),
}))

import campusReportRoutes from '../../modules/campus/report.routes'
import { csrfProtection } from '../../middleware/csrf'

const CHILD = '00000000-0000-4000-8000-000000000001'
const ARTIFACT = '00000000-0000-4000-8000-000000000002'
const LINK = '00000000-0000-4000-8000-000000000003'
let server: Server, origin: string
const url = (path: string) => origin + '/api/campus' + path
async function request(path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) {
  return fetch(url(path), {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-school-user': 'school-parent',
      'x-school-role': 'PARENT',
      'Cookie': 'huischool_csrf=school-token',
      'X-CSRF-Token': 'school-token',
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

describe('Huischool governed report HTTP surface', () => {
  it('pages School saved group history with a source-bound microsecond cursor using GET only',async()=>{
    const beforeGeneratedAt='2026-10-31T00:00:00.123456Z'
    state.group.history.mockResolvedValue({artifacts:[],nextCursor:null})
    const q=new URLSearchParams({organizationId:CHILD,runId:ARTIFACT,trackId:LINK,beforeGeneratedAt,beforeArtifactId:CHILD})
    const response=await request('/reports/groups/history?'+q,'GET',undefined,{'x-school-role':'ADMIN'})
    expect(response.status).toBe(200)
    expect(state.group.history).toHaveBeenCalledWith({actor:expect.objectContaining({accountDomain:'SCHOOL',role:'ADMIN'}),organizationId:CHILD,runId:ARTIFACT,trackId:LINK,before:{generatedAt:beforeGeneratedAt,artifactId:CHILD}})
    expect(state.group.generate).not.toHaveBeenCalled()
    q.delete('beforeArtifactId')
    expect((await request('/reports/groups/history?'+q,'GET',undefined,{'x-school-role':'ADMIN'})).status).toBe(400)
    expect(state.group.history).toHaveBeenCalledTimes(1)
  })
  it('routes paged group sources with a validated page to the current School actor',async()=>{
    state.group.sources.mockResolvedValue({sources:[],nextSourcePage:null})
    const response=await request('/reports/groups/sources?organizationId='+CHILD+'&page=2','GET',undefined,{'x-school-role':'ADMIN'})
    expect(response.status).toBe(200)
    expect(state.group.sources).toHaveBeenCalledWith(expect.objectContaining({accountDomain:'SCHOOL',role:'ADMIN'}),CHILD,2)
    const invalid=await request('/reports/groups/sources?organizationId='+CHILD+'&page=0','GET',undefined,{'x-school-role':'ADMIN'})
    expect(invalid.status).toBe(400)
    expect(state.group.sources).toHaveBeenCalledTimes(1)
  })
  beforeAll(async () => {
    const app = express()
    app.use(express.json())
    app.use('/api', csrfProtection)
    app.use('/api/campus', campusReportRoutes)
    server = app.listen(0, '127.0.0.1')
    await new Promise<void>(resolve => server.once('listening', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('missing test port')
    origin = 'http://127.0.0.1:' + address.port
  })
  afterAll(async () => {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  })
  beforeEach(() => {
    vi.clearAllMocks()
    state.config.campusParentReportEnabled = true
    state.parent.children.mockResolvedValue({ list: [] })
    state.parent.reports.mockResolvedValue({ list: [] })
    state.parent.readReport.mockResolvedValue({ audience: 'PARENT', mode: 'COMPLETION_ONLY', blocks: [] })
    state.parent.studentReportOptions.mockResolvedValue({ list: [] })
    state.parent.reportConsentPreview.mockResolvedValue({ canConsent: false })
    state.studentStatus.mockResolvedValue({ status: 'APPROVED' })
    state.participant.list.mockResolvedValue({ list: [] })
    state.participant.read.mockResolvedValue({ metrics: {} })
    state.professional.list.mockResolvedValue({ list: [] })
    state.professional.cognitiveAbility.mockResolvedValue({ list: [], hasMore: false })
    state.professional.read.mockResolvedValue({ projection:{kind:'PROTECTED_FEEDBACK',state:'suppressed'} })
    state.respondentSummary.mockResolvedValue({ schemaVersion:1, mode:'COMPLETION_ONLY', state:'COMPLETED' })
    state.group.catalog.mockResolvedValue({specs:[],sources:[],truncated:false})
    state.group.generate.mockResolvedValue({artifactId:ARTIFACT,kind:'SCHOOL_GROUP',state:'WITHHELD',metrics:{},limitations:[]})
    state.group.read.mockResolvedValue({artifactId:ARTIFACT,kind:'SCHOOL_GROUP',state:'WITHHELD',metrics:{},limitations:[]})
    state.protectedStudio.catalog.mockResolvedValue({specs:[],sources:[],truncated:false})
    state.protectedStudio.generate.mockResolvedValue({artifactId:ARTIFACT,subjectReference:'林-123456789ABC',status:'WITHHELD'})
    state.longitudinal.catalog.mockResolvedValue({subjects:[],specs:[],truncated:false})
    state.longitudinal.sources.mockResolvedValue({sources:[],truncated:false})
    state.longitudinal.generate.mockResolvedValue({artifactId:ARTIFACT,subjectReference:'林-ABCDEF123456',status:'AVAILABLE',note:'已生成'})
    state.groupLongitudinal.catalog.mockResolvedValue({sources:[],specs:[],truncated:false})
    state.groupLongitudinal.generate.mockResolvedValue({artifactId:ARTIFACT,kind:'SCHOOL_LONGITUDINAL',state:'WITHHELD',metrics:{},limitations:[]})
  })

  it('reports feature availability without leaking a parent report when disabled',async()=>{
    state.config.campusParentReportEnabled=false
    const disabled=await request('/reports/availability')
    expect(disabled.status).toBe(200)
    expect((await disabled.json()).data).toEqual({parentReportsEnabled:false})
    expect(disabled.headers.get('cache-control')).toBe('no-store')
    state.config.campusParentReportEnabled=true
    const enabled=await request('/reports/availability')
    expect((await enabled.json()).data).toEqual({parentReportsEnabled:true})
    expect(state.parent.children).not.toHaveBeenCalled()
  })
  it('never accepts a legacy/training credential as a campus session', async () => {
    const response = await request('/reports/parent/children', 'GET', undefined, { 'x-school-user': '', 'x-training-user': 'training-parent' })
    expect(response.status).toBe(401)
    expect(state.parent.children).not.toHaveBeenCalled()
  })
  it('remains closed while the reviewed parent portal feature is disabled', async () => {
    state.config.campusParentReportEnabled = false
    const response = await request('/reports/parent/children')
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(state.parent.children).not.toHaveBeenCalled()
  })
  it('never exposes a child internal account alias in the SCHOOL parent DTO', async () => {
    state.parent.children.mockResolvedValue({
      list:[{childId:CHILD,relationshipId:LINK,displayName:'internal-private-login'}],
      page:1,pageSize:20,hasMore:false,
    })
    const response = await request('/reports/parent/children')
    expect(response.status).toBe(200)
    const data=(await response.json()).data
    expect(data.list).toEqual([{childId:CHILD,relationshipId:LINK,childLabel:'孩子 · 关联 '+LINK.slice(-8)}])
    expect(JSON.stringify(data)).not.toMatch(/internal-private-login|displayName|username/)
  })
  it('passes authenticated SCHOOL parent identity to the existing per-grant read policy', async () => {
    const response = await request('/reports/parent/children/' + CHILD + '/reports/' + ARTIFACT)
    expect(response.status).toBe(200)
    expect(state.parent.readReport).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'school-parent', accountDomain: 'SCHOOL' }), CHILD, ARTIFACT,
    )
    expect(response.headers.get('cache-control')).toBe('no-store')
  })
  it('denies revoked or absent grants without returning report content', async () => {
    state.parent.readReport.mockRejectedValue(new ParentPortalError('PARENT_RESOURCE_NOT_FOUND', 404))
    const response = await request('/reports/parent/children/' + CHILD + '/reports/' + ARTIFACT)
    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ data: null })
  })
  it('withholds unreviewed campus student longitudinal numbers on list and deep links', async () => {
    // The shared participant projection may have released numeric values under
    // an older disclosure contract; SCHOOL needs an additional science gate.
    state.participant.list.mockResolvedValue({
      list: [{id:ARTIFACT, projection:{waves:[{ordinal:1,metrics:{wellbeing:{state:'present',value:42}}}],
        comparisons:[{metrics:{wellbeing:{delta:12}}}]}}],
    })
    state.participant.read.mockResolvedValue({
      waves:[{ordinal:1,metrics:{wellbeing:{value:42}}}],
      comparisons:[{metrics:{wellbeing:{delta:12}}}],
    })
    const listed = await request('/reports/student/longitudinal',
      'GET', undefined, {'x-school-role':'STUDENT'})
    expect(listed.status).toBe(200)
    const payload = (await listed.json()).data
    expect(payload).toMatchObject({
      list:[], releaseState:'WITHHELD_SCIENTIFIC_REVIEW',
    })
    expect(JSON.stringify(payload)).not.toMatch(/"value":42|"delta":12/)

    const detail = await request('/reports/student/longitudinal/'+ARTIFACT,
      'GET', undefined, {'x-school-role':'STUDENT'})
    expect(detail.status).toBe(404)
    expect((await detail.json()).data).toBeNull()
    expect(state.participant.list).not.toHaveBeenCalled()
    expect(state.participant.read).not.toHaveBeenCalled()
  })
  it('does not show student feedback before class approval', async () => {
    state.studentStatus.mockResolvedValue({ status: 'PENDING_CLASS_APPROVAL' })
    const response = await request('/reports/student/longitudinal', 'GET', undefined, { 'x-school-role': 'STUDENT' })
    expect(response.status).toBe(404)
    expect(state.participant.list).not.toHaveBeenCalled()
  })
  it('allows an approved campus student to read only their own contracted FINAL summary', async () => {
    const response = await request('/reports/student/executions/'+ARTIFACT,
      'GET', undefined, { 'x-school-role':'STUDENT' })
    expect(response.status).toBe(200)
    expect((await response.json()).data).toMatchObject({ mode:'COMPLETION_ONLY', state:'COMPLETED' })
    expect(state.respondentSummary).toHaveBeenCalledWith('school-parent', ARTIFACT)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })
  it('does not invoke a FINAL respondent result for a pending student', async () => {
    state.studentStatus.mockResolvedValue({ status:'PENDING_CLASS_APPROVAL' })
    const response = await request('/reports/student/executions/'+ARTIFACT,
      'GET', undefined, { 'x-school-role':'STUDENT' })
    expect(response.status).toBe(404)
    expect(state.respondentSummary).not.toHaveBeenCalled()
  })
  it('preserves an authority revocation when the source result is no longer readable', async () => {
    state.respondentSummary.mockRejectedValue(new ParentPortalError('PARENT_RESOURCE_NOT_FOUND',404))
    const response = await request('/reports/student/executions/'+ARTIFACT,
      'GET', undefined, { 'x-school-role':'STUDENT' })
    expect(response.status).toBe(404)
    expect((await response.json()).data).toBeNull()
  })
  it('refuses consent mutation without matching SCHOOL CSRF', async () => {
    const response = await request('/reports/relationships/' + LINK + '/artifacts/' + ARTIFACT + '/consent', 'POST', {
      consentVersion: 'v1', commandKey: '0123456789abcdef',
    }, { 'x-school-role': 'STUDENT', 'X-CSRF-Token': 'incorrect' })
    expect(response.status).toBe(403)
    expect(state.parent.acceptReportConsent).not.toHaveBeenCalled()
  })
  it('rejects caller-supplied parent identity and accepts only the fixed report binding', async () => {
    const response = await request('/reports/relationships/' + LINK + '/artifacts/' + ARTIFACT + '/consent', 'POST', {
      consentVersion: 'v1', commandKey: '0123456789abcdef', parentUserId: 'anyone',
    }, { 'x-school-role': 'STUDENT' })
    expect(response.status).toBe(400)
    expect(state.parent.acceptReportConsent).not.toHaveBeenCalled()
  })
  it('marks only current authoritative cognitive School parent publications', async () => {
    state.parent.reports.mockResolvedValue({ list: [
      { id: ARTIFACT, title: '获准认知任务反馈', publishedTool: {family:'BUNDLE',key:'ENMR',version:'1.0.0'} },
      { id: LINK, title: '其他报告', publishedTool: {family:'SCALE',key:'ENMR',version:'1.0.0'} },
      { id: CHILD, title: '历史获准反馈' },
    ] })
    const response = await request('/reports/parent/children/'+CHILD+'/reports')
    expect(response.status).toBe(200)
    expect((await response.json()).data.list).toEqual([
      { id: ARTIFACT, title: '获准认知任务反馈', cognitiveAbilityProductId: 'ENMR' },
      { id: LINK, title: '其他报告' }, { id: CHILD, title: '历史获准反馈' },
    ])
    expect(state.parent.reports).toHaveBeenCalledWith(expect.objectContaining({role:'PARENT'}), CHILD, 1, 20, true)
  })

  it('lists discoverable professional cognitive executions through the scoped school index', async () => {
    const cognitiveAbility = { list: [{executionId:ARTIFACT,subjectAlias:'林-AB12CD34EF56',productId:'ECAB'}], hasMore: false }
    state.professional.cognitiveAbility.mockResolvedValue(cognitiveAbility)
    const response = await request('/reports/professional/organizations/'+CHILD+'/artifacts','GET',undefined,{'x-school-role':'TEACHER'})
    expect(response.status).toBe(200)
    expect((await response.json()).data).toEqual({ list: [], cognitiveAbility })
    expect(state.professional.cognitiveAbility).toHaveBeenCalledWith(expect.objectContaining({accountDomain:'SCHOOL',role:'TEACHER'}), CHILD)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('requires the live counselor relationship on every professional detail read', async () => {
    state.professional.read.mockRejectedValue(new ParentPortalError('CAMPUS_REPORT_NOT_FOUND',404))
    const response = await request('/reports/professional/organizations/'+CHILD+'/artifacts/'+ARTIFACT,'GET',undefined,{'x-school-role':'TEACHER'})
    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({data:null})
    expect(state.professional.read).toHaveBeenCalledWith(expect.objectContaining({
      userId:'school-parent',accountDomain:'SCHOOL',
    }),CHILD,ARTIFACT)
  })
  it('rejects officer disclosure grants without a recent CAMPUS TOTP step-up', async () => {
    const response = await request('/reports/relationships/' + LINK + '/artifacts/' + ARTIFACT + '/grants', 'POST', {
      commandKey:'0123456789abcdef', consentId:CHILD,
    }, { 'x-school-role':'TEACHER' })
    expect(response.status).toBe(403)
    expect(state.parent.grantReport).not.toHaveBeenCalled()
  })
  it('rejects report publication without a recent CAMPUS TOTP step-up', async () => {
    const response = await request('/reports/officer/artifacts/' + ARTIFACT + '/publish', 'POST', {
      templateKey:'parent-report-availability',templateVersion:'1.0.0',
      previewHash:'a'.repeat(64),expectedVersion:0,commandKey:'0123456789abcdef',
    }, { 'x-school-role':'ADMIN' })
    expect(response.status).toBe(403)
    expect(state.publisher.publish).not.toHaveBeenCalled()
  })
  it('preserves an officer source/permission denial on the school reporting endpoint', async () => {
    state.publisher.list.mockRejectedValue(new ParentPortalError('PARENT_RESOURCE_NOT_FOUND', 404))
    const response = await request('/reports/officer/artifacts?organizationId=' + CHILD, 'GET', undefined, { 'x-school-role': 'ADMIN' })
    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ data: null })
  })
  it('does not permit TRAINING or unauthenticated group reporting',async()=>{
    const response=await request('/reports/groups/catalog?organizationId='+CHILD,
      'GET',undefined,{'x-school-user':'','x-training-user':'training-admin'})
    expect(response.status).toBe(401)
    expect(state.group.catalog).not.toHaveBeenCalled()
  })
  it('denies school group generation without recent TOTP or matching CSRF',async()=>{
    const body={organizationId:CHILD,runId:CHILD,trackId:ARTIFACT,specId:LINK}
    const missing=await request('/reports/groups','POST',body,{'x-school-role':'ADMIN'})
    expect(missing.status).toBe(403)
    const forged=await request('/reports/groups','POST',body,{
      'x-school-role':'ADMIN','x-recent-school-mfa':'true','X-CSRF-Token':'wrong',
    })
    expect(forged.status).toBe(403)
    expect(state.group.generate).not.toHaveBeenCalled()
  })
  it('disallows arbitrary membership selection and subject-targeted filters in school aggregate POST',async()=>{
    const response=await request('/reports/groups','POST',{
      organizationId:CHILD,runId:CHILD,trackId:ARTIFACT,specId:LINK,
      cohortSelector:{schemaVersion:2,clauses:[{kind:'MEMBERSHIP_IDS',membershipIds:[CHILD]}],combine:'ALL'},
    },{'x-school-role':'ADMIN','x-recent-school-mfa':'true'})
    expect(response.status).toBe(400)
    expect(state.group.generate).not.toHaveBeenCalled()
  })
  it('accepts only whole-source arguments in the authorized school report path',async()=>{
    const body={organizationId:CHILD,runId:CHILD,trackId:ARTIFACT,specId:LINK}
    const response=await request('/reports/groups','POST',body,{
      'x-school-role':'ADMIN','x-recent-school-mfa':'true',
    })
    expect(response.status).toBe(200)
    expect((await response.json()).data).toMatchObject({state:'WITHHELD',metrics:{}})
    expect(state.group.generate).toHaveBeenCalledWith({
      actor:expect.objectContaining({accountDomain:'SCHOOL',role:'ADMIN'}),
      ...body,
    })
    expect(response.headers.get('cache-control')).toBe('no-store')
  })
  it('accepts a selected leaf with single-dimension class OR selection',async()=>{
    const leaf={slotKey:'scale:a',unitType:'SCALE',instrumentKey:'a',instrumentVersion:'1',compiledRuntimeHash:'a'.repeat(64)}
    const body={organizationId:CHILD,runId:CHILD,trackId:ARTIFACT,specId:LINK,leaf,selection:{kind:'CLASSES',ids:[CHILD]}}
    const response=await request('/reports/groups','POST',body,{'x-school-role':'ADMIN','x-recent-school-mfa':'true'})
    expect(response.status).toBe(200)
    expect(state.group.generate).toHaveBeenCalledWith({actor:expect.objectContaining({accountDomain:'SCHOOL',role:'ADMIN'}),...body})
    const invalid=await request('/reports/groups','POST',{...body,selection:{kind:'MEMBERSHIP_IDS',ids:[CHILD]}},{'x-school-role':'ADMIN','x-recent-school-mfa':'true'})
    expect(invalid.status).toBe(400)
  })
  it('reads an old group artifact only through fresh current school authorization',async()=>{
    const response=await request('/reports/groups/'+CHILD+'/'+ARTIFACT,'GET',
      undefined,{'x-school-role':'ADMIN'})
    expect(response.status).toBe(200)
    expect(state.group.read).toHaveBeenCalledWith({
      actor:expect.objectContaining({accountDomain:'SCHOOL',role:'ADMIN'}),
      organizationId:CHILD,artifactId:ARTIFACT,
    })
  })

  it('does not expose protected case discovery to an unauthenticated/training identity',async()=>{
    const response=await request('/reports/protected/catalog?organizationId='+CHILD,
      'GET',undefined,{'x-school-user':'','x-training-user':'training-therapist'})
    expect(response.status).toBe(401)
    expect(state.protectedStudio.catalog).not.toHaveBeenCalled()
  })
  it('requires SCHOOL step-up and exact CSRF for pseudonymous professional generation',async()=>{
    const body={organizationId:CHILD,runId:CHILD,trackId:ARTIFACT,
      subjectReference:'林-123456789ABC',relationshipKind:'CLASS_TEACHER_STUDENT',
      perspective:'OBSERVER_REPORT',specId:LINK}
    expect((await request('/reports/protected','POST',body,
      {'x-school-role':'TEACHER'})).status).toBe(403)
    expect((await request('/reports/protected','POST',body,{
      'x-school-role':'TEACHER','x-recent-school-mfa':'true',
      'X-CSRF-Token':'wrong',
    })).status).toBe(403)
    expect(state.protectedStudio.generate).not.toHaveBeenCalled()
  })
  it('rejects exact student IDs, arbitrary metrics or unauthorized audience in request',async()=>{
    const body={organizationId:CHILD,runId:CHILD,trackId:ARTIFACT,
      subjectReference:'林-123456789ABC',relationshipKind:'CLASS_TEACHER_STUDENT',
      perspective:'OBSERVER_REPORT',specId:LINK}
    const headers={'x-school-role':'TEACHER','x-recent-school-mfa':'true'}
    const bad=await request('/reports/protected','POST',{
      ...body,subjectUserId:'student-private-id',
    },headers)
    expect(bad.status).toBe(400)
    const badRef=await request('/reports/protected','POST',{
      ...body,subjectReference:'student-private-id',
    },headers)
    expect(badRef.status).toBe(400)
    const badAudience=await request('/reports/protected','POST',{
      ...body,audience:'PARENT',
    },headers)
    expect(badAudience.status).toBe(400)
    expect(state.protectedStudio.generate).not.toHaveBeenCalled()
  })
  it('passes only a school-scoped subject reference to the authoritative professional generator',async()=>{
    const body={organizationId:CHILD,runId:CHILD,trackId:ARTIFACT,
      subjectReference:'林-123456789ABC',relationshipKind:'CLASS_TEACHER_STUDENT',
      perspective:'OBSERVER_REPORT',specId:LINK}
    const response=await request('/reports/protected','POST',body,
      {'x-school-role':'TEACHER','x-recent-school-mfa':'true'})
    expect(response.status).toBe(200)
    expect((await response.json()).data).toMatchObject({
      subjectReference:'林-123456789ABC',status:'WITHHELD',
    })
    expect(state.protectedStudio.generate).toHaveBeenCalledWith({
      actor:expect.objectContaining({accountDomain:'SCHOOL',role:'TEACHER'}),...body,
    })
  })

  it('protects clinical longitudinal generation with school MFA and CSRF',async()=>{
    const body={organizationId:CHILD,subjectReference:'林-ABCDEF123456',
      specId:ARTIFACT,sources:[{runId:CHILD,trackId:ARTIFACT},{runId:LINK,trackId:CHILD}]}
    const without=await request('/reports/longitudinal','POST',body,
      {'x-school-role':'TEACHER'})
    expect(without.status).toBe(403)
    const forged=await request('/reports/longitudinal','POST',body,
      {'x-school-role':'TEACHER','x-recent-school-mfa':'true',
        'X-CSRF-Token':'not-school-token'})
    expect(forged.status).toBe(403)
    expect(state.longitudinal.generate).not.toHaveBeenCalled()
  })
  it('rejects extraneous subjectUserId, age claims or browser-supplied scoring data',async()=>{
    const body={organizationId:CHILD,subjectReference:'林-ABCDEF123456',specId:ARTIFACT,
      sources:[{runId:CHILD,trackId:ARTIFACT},{runId:LINK,trackId:CHILD}]}
    const header={'x-school-role':'TEACHER','x-recent-school-mfa':'true'}
    for(const invalid of [
      {...body,subjectUserId:'hidden-student'},
      {...body,sourceScores:{metric:3}},
      {...body,sources:[{runId:CHILD,trackId:ARTIFACT}]},
      {...body,subjectReference:'school_login_name'},
    ]){
      expect((await request('/reports/longitudinal','POST',invalid,header)).status).toBe(400)
    }
    expect(state.longitudinal.generate).not.toHaveBeenCalled()
  })
  it('passes valid pseudonym-only longitudinal request to server-authoritative scope',async()=>{
    const body={organizationId:CHILD,subjectReference:'林-ABCDEF123456',specId:ARTIFACT,
      sources:[{runId:CHILD,trackId:ARTIFACT},{runId:LINK,trackId:CHILD}]}
    const result=await request('/reports/longitudinal','POST',body,
      {'x-school-role':'TEACHER','x-recent-school-mfa':'true'})
    expect(result.status).toBe(200)
    expect((await result.json()).data).toMatchObject({
      status:'AVAILABLE',subjectReference:'林-ABCDEF123456'})
    expect(state.longitudinal.generate).toHaveBeenCalledWith({
      actor:expect.objectContaining({accountDomain:'SCHOOL',role:'TEACHER'}),...body,
    })
    expect(result.headers.get('cache-control')).toBe('no-store')
  })

  it('requires recent SCHOOL MFA and CSRF for fixed-group longitudinal generation',async()=>{
    const body={organizationId:CHILD,specId:ARTIFACT,
      analysisKind:'REPEATED_COHORT',
      sources:[{runId:CHILD,trackId:ARTIFACT},{runId:LINK,trackId:ARTIFACT}]}
    expect((await request('/reports/groups/longitudinal','POST',body,
      {'x-school-role':'ADMIN'})).status).toBe(403)
    expect((await request('/reports/groups/longitudinal','POST',body,
      {'x-school-role':'ADMIN','x-recent-school-mfa':'true','X-CSRF-Token':'wrong'})).status).toBe(403)
    expect(state.groupLongitudinal.generate).not.toHaveBeenCalled()
  })
  it('prohibits direct subgroup selectors, memberIds and unvalidated longitudinal modes',async()=>{
    const body={organizationId:CHILD,specId:ARTIFACT,analysisKind:'MATCHED_LONGITUDINAL',
      sources:[{runId:CHILD,trackId:ARTIFACT},{runId:LINK,trackId:ARTIFACT}]}
    const headers={'x-school-role':'ADMIN','x-recent-school-mfa':'true'}
    for(const untrusted of [
      {...body,cohortSelector:{schemaVersion:2,clauses:[{kind:'MEMBERSHIP_IDS',membershipIds:[CHILD]}]}},
      {...body,mode:'PAIRWISE'},
      {...body,sources:[{runId:CHILD,trackId:ARTIFACT}]},
      {...body,subjectUserId:CHILD},
    ])expect((await request('/reports/groups/longitudinal','POST',untrusted,headers)).status).toBe(400)
    expect(state.groupLongitudinal.generate).not.toHaveBeenCalled()
  })
  it('routes longitudinal group catalog before the generic two-segment historical read',async()=>{
    const response=await request('/reports/groups/longitudinal/catalog?organizationId='+CHILD,
      'GET',undefined,{'x-school-role':'ADMIN'})
    expect(response.status).toBe(200)
    expect(state.groupLongitudinal.catalog).toHaveBeenCalledWith(
      expect.objectContaining({accountDomain:'SCHOOL'}),CHILD)
    expect(state.group.read).not.toHaveBeenCalled()
  })
  it('rejects the legacy arbitrary-Run longitudinal POST after the current manager check',async()=>{
    const body={organizationId:CHILD,specId:ARTIFACT,
      analysisKind:'REPEATED_COHORT',
      sources:[{runId:CHILD,trackId:ARTIFACT},{runId:LINK,trackId:ARTIFACT}]}
    const response=await request('/reports/groups/longitudinal','POST',body,
      {'x-school-role':'ADMIN','x-recent-school-mfa':'true'})
    expect(response.status).toBe(409)
    expect(state.groupManager).toHaveBeenCalledWith(expect.objectContaining({accountDomain:'SCHOOL',role:'ADMIN'}),CHILD)
    expect(state.groupLongitudinal.generate).not.toHaveBeenCalled()
  })

  it('mounts the published-plan command under the existing School auth, MFA and CSRF surface',async()=>{
    state.groupPlan.generate.mockResolvedValue({artifactId:ARTIFACT})
    const body={planId:CHILD,sourceKey:'track:leaf',throughWaveId:LINK,specId:ARTIFACT}
    const path='/reports/groups/plans/'+CHILD+'/'+LINK
    expect((await request(path,'POST',body,{'x-school-role':'ADMIN'})).status).toBe(403)
    const response=await request(path,'POST',body,{'x-school-role':'ADMIN','x-recent-school-mfa':'true'})
    expect(response.status).toBe(200)
    expect(state.groupPlan.generate).toHaveBeenCalledWith({actor:expect.objectContaining({accountDomain:'SCHOOL',role:'ADMIN'}),organizationId:CHILD,runId:LINK,...body})
    expect(state.groupLongitudinal.generate).not.toHaveBeenCalled()
  })

})
