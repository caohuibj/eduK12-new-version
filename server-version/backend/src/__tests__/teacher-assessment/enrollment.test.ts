import { describe, expect, it } from 'vitest'
import { resolveTeacherEligibility, type TeacherEligibilityProfile } from '../../modules/teacher-assessment/enrollment'

const terms = {draft:{mode:'RESEARCH' as const,scenario:'A' as const,consentVersion:'1.0.0' as const},allowsDeclaredAdult:false}
const body = {consentAccepted:true,consentVersion:'1.0.0',eligibilityDeclarations:{adult:true,teachingStatus:'NEW_TEACHER' as const}}
const profile:TeacherEligibilityProfile = {synthetic:false,adultStatus:'ADULT',teachingStatus:'NEW_TEACHER',readsChinese:true,
  ordinaryK12:true,currentlyTeaching:true,taughtInLastYear:true,teachingMonths:10}
describe('teacher enrollment eligibility',() => {
  it('distinguishes project-permitted declarations from verified adult evidence',() => {
    expect(resolveTeacherEligibility(body,terms,profile).adultEvidence).toBe('VERIFIED')
    expect(() => resolveTeacherEligibility(body,terms,{...profile,adultStatus:'UNKNOWN'})).toThrow()
    expect(resolveTeacherEligibility(body,{...terms,allowsDeclaredAdult:true},{...profile,adultStatus:'UNKNOWN'}).adultEvidence).toBe('DECLARED')
    expect(() => resolveTeacherEligibility(body,{...terms,allowsDeclaredAdult:true},{...profile,adultStatus:'MINOR'})).toThrow()
  })
  it('checks consent, language, K12 population, and the under-two-year limit independently',() => {
    for (const changes of [{readsChinese:false},{ordinaryK12:false},{teachingMonths:24},{teachingMonths:null},{teachingStatus:'APPLICANT'}])
      expect(() => resolveTeacherEligibility(body,terms,{...profile,...changes})).toThrow()
    for (const changes of [{consentAccepted:false},{consentVersion:'old'}])
      expect(() => resolveTeacherEligibility({...body,...changes},terms,profile)).toThrow(expect.objectContaining({code:'CONSENT_REQUIRED'}))
    for (const stage of ['APPLICANT','PRE_SERVICE'] as const)
      expect(resolveTeacherEligibility({...body,eligibilityDeclarations:{adult:true,teachingStatus:stage}},terms,{...profile,teachingStatus:stage,teachingMonths:null}).teachingStatus).toBe(stage)
  })
  it('applies current teaching in B and current or recent teaching in C',() => {
    const study = (scenario:'B'|'C') => ({...terms,draft:{...terms.draft,scenario}})
    expect(() => resolveTeacherEligibility(body,study('B'),{...profile,currentlyTeaching:false})).toThrow()
    expect(resolveTeacherEligibility(body,study('C'),{...profile,currentlyTeaching:false}).adultEvidence).toBe('VERIFIED')
    expect(() => resolveTeacherEligibility(body,study('C'),{...profile,currentlyTeaching:false,taughtInLastYear:false})).toThrow()
  })
  it('keeps demonstration and real enrollment identities separate',() => {
    const demo={...terms,draft:{...terms.draft,mode:'DEMO' as const}}
    expect(() => resolveTeacherEligibility(body,demo,profile)).toThrow()
    expect(() => resolveTeacherEligibility(body,terms,{...profile,synthetic:true})).toThrow()
    expect(resolveTeacherEligibility(body,demo,{...profile,synthetic:true}).synthetic).toBe(true)
  })
})
