import { describe, expect, it } from 'vitest'
import { adminWorkspaceRedirect, entryAdminEnrollmentRedirect, entryAdminEnrollmentUrl, entryAdminLoginUrl, productOrigins, surveyAdminLoginUrl, surveyInvitationUrl, surveyRecruitmentUrl } from './origins'
import { surveyGovernanceNavigation } from '../components/app-shell/navigation'

describe('trusted product origin links', () => {
  it.each(['https://admin.eduk12.top','https://research.eduk12.top','https://survey.eduk12.top','https://school.eduk12.top','https://teacher.eduk12.top','https://training.eduk12.top','http://TRAINING.EDUK12.TOP.:8080'])(
    'uses canonical HTTPS production origins for %s', origin => {
      expect(productOrigins(origin, false)).toEqual({admin:'https://admin.eduk12.top',training:'https://training.eduk12.top',survey:'https://research.eduk12.top',school:'https://school.eduk12.top',teacher:'https://teacher.eduk12.top'})
      expect(surveyAdminLoginUrl(origin, false)).toBe('https://admin.eduk12.top/admin/login?returnTo=%2Fadmin%2Fsurvey-researchers')
    })
  it('moves legacy administrator deep links to the fixed host and leaves participant links on Training', () => {
    const target = '/admin/login'
    const suffix = '?returnTo=%2Fadmin%2Fsystem'
    expect(adminWorkspaceRedirect(target,suffix,'https://training.eduk12.top')).toBe('https://admin.eduk12.top'+target+suffix)
    expect(adminWorkspaceRedirect('/admin/huischool','?standardTool=licensed_scale','https://eduk12.top')).toBe('https://admin.eduk12.top/admin/huischool?standardTool=licensed_scale')
    expect(adminWorkspaceRedirect('/login','','https://training.eduk12.top')).toBeNull()
    expect(adminWorkspaceRedirect(target,suffix,'https://admin.eduk12.top')).toBeNull()
    expect(adminWorkspaceRedirect(target,suffix,'https://example.test')).toBeNull()
  })
  it.each([
    ['TRAINING','training','/admin/training'],
    ['SURVEY','research','/admin/survey-researchers'],
    ['HUISCHOOL','school','/admin/huischool'],
    ['HUITEACHER','teacher','/admin/huiteacher'],
  ] as const)('uses the product entry and fixed, branded binding destination for %s', (entry,host,returnTo) => {
    for (const activate of [true,false]) {
      const landing = new URL(entryAdminEnrollmentUrl(entry,activate,'https://admin.eduk12.top',false))
      expect(landing.href).toBe(`https://${host}.eduk12.top/admin/security/setup${activate?'?activate=1':''}`)
      landing.searchParams.set('returnTo','https://unknown.test/admin')
      landing.searchParams.set('enrollmentToken','synthetic-ticket')
      const target = new URL(entryAdminEnrollmentRedirect(landing.pathname,landing.search,landing.origin,false)!)
      expect(target.origin).toBe('https://admin.eduk12.top')
      expect(target.pathname).toBe('/admin/security/enroll')
      expect(Object.fromEntries(target.searchParams))
        .toEqual(activate?{returnTo,activate:'1'}:{returnTo})
    }
  })
  it('keeps the product landing route restricted to recognised product origins', () => {
    const path = '/admin/security/setup'
    expect(entryAdminEnrollmentRedirect(path,'?activate=1','https://admin.eduk12.top',false)).toBeNull()
    expect(entryAdminEnrollmentRedirect(path,'?activate=1','https://training.eduk12.top.unknown.test',false)).toBeNull()
    expect(entryAdminEnrollmentRedirect('/admin/security/enroll','?activate=1','https://training.eduk12.top',false)).toBeNull()
    expect(entryAdminEnrollmentRedirect(path,'?activate=1','http://teacher.localhost:5173',true))
      .toBe('http://localhost:5173/admin/security/enroll?returnTo=%2Fadmin%2Fhuiteacher&activate=1')
    expect(entryAdminEnrollmentRedirect(path,'?activate=1','https://survey.eduk12.top',false))
      .toBe('https://admin.eduk12.top/admin/security/enroll?returnTo=%2Fadmin%2Fsurvey-researchers&activate=1')
  })
  it('opens the canonical School administrator login from School without changing account authority', () => {
    expect(entryAdminLoginUrl('HUISCHOOL','https://school.eduk12.top',false))
      .toBe('https://admin.eduk12.top/admin/login?returnTo=%2Fadmin%2Fhuischool')
  })
  it.each(['localhost','127.0.0.1','survey.localhost','training.localhost'])(
    'preserves local protocol and port with an allowed admin cookie host: %s', host => {
      for (const scheme of ['http','https']) {
        const origin=`${scheme}://${host}:5173`
        const admin=`${scheme}://${host==='127.0.0.1'?host:'localhost'}:5173`
        expect(productOrigins(origin,true)).toEqual({admin,training:`${scheme}://training.localhost:5173`,survey:`${scheme}://survey.localhost:5173`,school:`${scheme}://school.localhost:5173`,teacher:`${scheme}://teacher.localhost:5173`})
        expect(surveyAdminLoginUrl(origin,true)).toBe(admin+'/admin/login?returnTo=%2Fadmin%2Fsurvey-researchers')
        expect(productOrigins(origin,false)).toBeNull()
      }
    })
  it.each(['','/','//training.eduk12.top','javascript:alert(1)','file:///tmp','https://training.eduk12.top.evil.test',
    'https://eviltraining.eduk12.top','http://evil.localhost:5173','http://evillocalhost','http://[::1]:5173',
    'https://evil.test@training.eduk12.top','https://training.eduk12.top/path','https://training.eduk12.top?token=x',
    'https://training.eduk12.top#token=x'])(
    'fails closed for %s', origin => {
      expect(productOrigins(origin,true)).toBeNull()
      expect(surveyAdminLoginUrl(origin,true)).toBeNull()
      expect(surveyInvitationUrl('claim','synthetic-token',origin,true)).toBeNull()
      expect(surveyRecruitmentUrl('https://survey.eduk12.top/r/public-id#entry=synthetic-token',origin,true)).toBeNull()
    })
  it.each(['claim','reset-password'] as const)('keeps %s capabilities only in the matching origin fragment', kind => {
    const local=surveyInvitationUrl(kind,'synthetic&?#/token','http://localhost:5173',true)!
    const url=new URL(local)
    expect(url.origin).toBe('http://survey.localhost:5173')
    expect(url.pathname).toBe('/'+kind);expect(url.search).toBe('')
    expect(new URLSearchParams(url.hash.slice(1)).get('token')).toBe('synthetic&?#/token')
    expect(surveyInvitationUrl(kind,'synthetic-token','https://training.eduk12.top',false)).toBe(`https://research.eduk12.top/${kind}#token=synthetic-token`)
  })
  it('maps only the exact server recruitment URL contract to the local environment', () => {
    const source='https://survey.eduk12.top/r/0fc1aafe-fb69-4c89-a33a-c9092388fd20#entry=synthetic_token-1'
    expect(surveyRecruitmentUrl(source,'http://survey.localhost:5173',true)).toBe(source.replace('https://survey.eduk12.top','http://survey.localhost:5173'))
    const current = source.replace('https://survey.eduk12.top','https://research.eduk12.top')
    expect(surveyRecruitmentUrl(source,'https://survey.eduk12.top',false)).toBe(current)
    expect(surveyRecruitmentUrl(current,'https://research.eduk12.top',false)).toBe(current)
  })
  it.each(['https://evil.test/r/id#entry=x','http://survey.eduk12.top/r/id#entry=x','https://survey.eduk12.top:123/r/id#entry=x','https://research.eduk12.top.attacker.test/r/id#entry=x',
    'https://user@survey.eduk12.top/r/id#entry=x','https://survey.eduk12.top/r/id?x=1#entry=x',
    'https://survey.eduk12.top/r/%2f%2fevil#entry=x','https://survey.eduk12.top/r/id#entry=x&next=y',
    'https://survey.eduk12.top/r/id#entry=','https://survey.eduk12.top/r/id#entry=%3Cscript%3E',
    'javascript:alert(1)','/r/id#entry=x'])(
    'rejects malformed or untrusted recruitment URL %s', source => {
      expect(surveyRecruitmentUrl(source,'http://survey.localhost:5173',true)).toBeNull()
    })
  it.each(['https://training.eduk12.top','http://localhost:5173','http://127.0.0.1:5173','http://training.localhost:5173','https://unknown.test'])(
    'requires an independent entry grant for navigation at %s', origin => {
      for(const role of ['ADMIN','TEACHER','STUDENT','PARENT',undefined] as const)
        for(const platformRole of ['SYSTEM_ADMIN','STANDARD',null,undefined])
          expect(surveyGovernanceNavigation(Boolean(productOrigins(origin,true)),role,platformRole,[{entry:'SURVEY'}]).length)
            .toBe(origin!=='https://unknown.test'?1:0)
    })
})
