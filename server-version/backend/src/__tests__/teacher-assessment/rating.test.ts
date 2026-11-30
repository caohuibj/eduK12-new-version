import { describe, expect, it } from 'vitest'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { bindTeacherRatingWork, resolveTeacherRatings, validateTeacherMark, type TeacherMark, type TeacherRatingSeat } from '../../modules/teacher-assessment/rating'

const source={sourceKind:'EVIDENCE_ARTIFACT' as const,sourceRef:'sealed-fixture',sourceHash:canonicalHash('source-fixture'),fields:{observation:'甲📚乙\r\n丙'}}
const ids=['evidence','action','check','revision']
const makeWork=(sources=[source],scenario:'A'|'B'|'C'='B')=>bindTeacherRatingWork({scenario,itemId:'test-item',workRef:'test-observation-unit',
  rubricVersion:'1.0.0',rubricHash:canonicalHash(ids),sources,dimensions:ids.map(dimensionId=>({dimensionId,allowedNullReasons:['NO_RESPONSE','NO_OPPORTUNITY']}))})
const work=makeWork()
const quote={sourceKind:source.sourceKind,sourceRef:source.sourceRef,fieldId:'observation',start:1,end:3,quote:'📚'}
const scored=(score:number):TeacherMark=>({score,nullReason:null,evidenceSpans:[{...quote}]})
const unavailable:TeacherMark={score:null,nullReason:'NO_RESPONSE',evidenceSpans:[]}
function seat(role:TeacherRatingSeat['role'],scores:(number|null)[],state:TeacherRatingSeat['state']='SUBMITTED'):TeacherRatingSeat {
  return {role,raterId:'8a6b145e-23fd-4c5b-a530-00000000000'+['FIRST','SECOND','ADJUDICATOR'].indexOf(role),rubricVersion:'1.0.0',responseSnapshotHash:work.responseSnapshotHash,state,
    dimensions:Object.fromEntries(scores.map((n,i)=>[ids[i],{...(n===null?unavailable:scored(n)),...(role==='ADJUDICATOR'?{comment:'reviewed this dimension'}:{})}]))}
}

describe('frozen manual rating evidence',()=>{
  it('binds literal UTF-16 half-open spans to the same work, original field and source kind',()=>{
    expect(validateTeacherMark(work,'action',scored(1)).score).toBe(1)
    for (const patch of [{sourceRef:'another-seal'},{sourceKind:'NATIVE_RESPONSE'},{fieldId:'not-original'},
      {fieldId:'constructor'},{start:2,end:3,quote:'\udcda'},{start:0,end:1,quote:'乙'},{start:3,end:6,quote:'乙\n'},
      {start:0,end:0,quote:''},{start:2,end:50,quote:'乙'}])
      expect(()=>validateTeacherMark(work,'action',{...scored(1),evidenceSpans:[{...quote,...patch}]})).toThrow()
    const line={...quote,start:3,end:7,quote:'乙\r\n丙'}
    expect(validateTeacherMark(work,'action',{...scored(1),evidenceSpans:[line]}).evidenceSpans[0]).toEqual(line)
    expect(()=>validateTeacherMark(work,'unknown',scored(1))).toThrow()
    expect(bindTeacherRatingWork({scenario:'B',itemId:'test-item',workRef:'another-unit',rubricVersion:'1.0.0',rubricHash:canonicalHash(ids),sources:[source],
      dimensions:ids.map(dimensionId=>({dimensionId,allowedNullReasons:['NO_RESPONSE','NO_OPPORTUNITY']}))}).responseSnapshotHash).not.toBe(work.responseSnapshotHash)
  })

  it('distinguishes a documented absence of expected evidence from an empty response or unavailable opportunity',()=>{
    const absent={score:0,nullReason:null,evidenceSpans:[],absentEvidenceReason:'criterion absent from the submitted observation'}
    expect(validateTeacherMark(work,'evidence',absent).score).toBe(0)
    expect(()=>validateTeacherMark(work,'evidence',{...absent,score:1})).toThrow()
    expect(()=>validateTeacherMark(work,'evidence',{...absent,absentEvidenceReason:' '})).toThrow()
    const empty=makeWork([{...source,fields:{observation:' \t'}}])
    expect(()=>validateTeacherMark(empty,'action',absent)).toThrow()
    expect(validateTeacherMark(empty,'action',unavailable).score).toBeNull()
    expect(()=>validateTeacherMark(empty,'action',{...unavailable,nullReason:'NO_OPPORTUNITY'})).toThrow()
    expect(()=>validateTeacherMark(work,'action',{...unavailable,nullReason:'TECHNICAL_FAILURE'})).toThrow()
    const restricted=bindTeacherRatingWork({scenario:'C',workRef:'session',itemId:'observation',rubricVersion:'1.0.0',rubricHash:canonicalHash(ids),sources:[source],
      dimensions:[{dimensionId:'opportunity',allowedNullReasons:['NO_OPPORTUNITY'],requiredNullReason:'NO_OPPORTUNITY'}]})
    expect(()=>validateTeacherMark(restricted,'opportunity',scored(0))).toThrow()
    expect(validateTeacherMark(restricted,'opportunity',{...unavailable,nullReason:'NO_OPPORTUNITY'}).score).toBeNull()
  })

  it('requires independently submitted seats and the exact work revision, including for adjudication',()=>{
    const a=seat('FIRST',[3,1,2,2]),b=seat('SECOND',[1,3,2,2]),c=seat('ADJUDICATOR',[2,2,2,3])
    expect(resolveTeacherRatings(work,[a,{...b,state:'DRAFT'}])).toMatchObject({state:'RATING_PENDING',earned:null,final:null})
    expect(()=>resolveTeacherRatings(work,[a,{...b,raterId:a.raterId.toUpperCase()}])).toThrow()
    expect(()=>resolveTeacherRatings(work,[a,{...b,responseSnapshotHash:'0'.repeat(64)}])).toThrow()
    expect(()=>resolveTeacherRatings(work,[a,{...b,role:'FIRST'}])).toThrow()
    expect(()=>resolveTeacherRatings(work,[a,c])).toThrow()
    expect(()=>resolveTeacherRatings(work,[a,b,{...c,raterId:b.raterId}])).toThrow()
    expect(()=>resolveTeacherRatings(work,[a,b,{...c,dimensions:{...c.dimensions,action:scored(2)}}])).toThrow()
    expect(()=>resolveTeacherRatings(work,[a,{...b,dimensions:{action:scored(1)}}])).toThrow()
    expect(resolveTeacherRatings(work,[a,b])).toMatchObject({state:'ADJUDICATION_PENDING',final:null,meanAbsoluteDifference:1})
    expect(()=>resolveTeacherRatings(work,[a,b,{...c,dimensions:{...c.dimensions,check:{...unavailable,comment:'reviewed'}}}])).toThrow(/jointly ratable/)
    expect(resolveTeacherRatings(work,[c,b,a])).toMatchObject({state:'FINAL',final:[2,2,2,3],earned:9,adjudicated:true})
    expect(()=>resolveTeacherRatings(work,[seat('FIRST',[2,2,2,2]),seat('SECOND',[2,2,2,2]),c])).toThrow()
  })

  it('enforces the submitted A summary and the C dimension reasons while permitting incomplete drafts',()=>{
    const a=makeWork([source],'A'), c=makeWork([source],'C')
    const first=seat('FIRST',[2,2,2,2])
    const aRow={...first,responseSnapshotHash:a.responseSnapshotHash}
    for (const evidenceSummary of [undefined,'甲'.repeat(14),'乙'.repeat(301)]) {
      expect(()=>resolveTeacherRatings(a,[{...aRow,evidenceSummary}])).toThrow(/evidence summary/)
    }
    for (const length of [15,300]) {
      expect(resolveTeacherRatings(a,[{...aRow,evidenceSummary:'甲'.repeat(length)}]).state).toBe('RATING_PENDING')
    }
    expect(resolveTeacherRatings(a,[{...aRow,state:'DRAFT'}]).state).toBe('RATING_PENDING')
    const cRow={...first,responseSnapshotHash:c.responseSnapshotHash}
    expect(()=>resolveTeacherRatings(c,[cRow])).toThrow(/brief reason/)
    const dimensions=Object.fromEntries(Object.entries(cRow.dimensions).map(([id,mark])=>[id,{...mark,comment:'Brief reason'}]))
    expect(resolveTeacherRatings(c,[{...cRow,dimensions}]).state).toBe('RATING_PENDING')
  })

  it('routes A reviewer omissions to review while respecting a sealed unavailable dimension',()=>{
    const a=makeWork([source],'A')
    const independent=(frozen:typeof a, role:'FIRST'|'SECOND')=>({...seat(role,[2,2,2,null]),
      evidenceSummary:'合成作品证据摘要供本回归验证评阅使用。',responseSnapshotHash:frozen.responseSnapshotHash})
    expect(resolveTeacherRatings(a,[independent(a,'FIRST'),independent(a,'SECOND')])).toMatchObject({
      state:'ADJUDICATION_PENDING',reason:'MISSING_DIMENSION_REVIEW',final:null})
    const allMissing=(role:'FIRST'|'SECOND'|'ADJUDICATOR')=>({...seat(role,[null,null,null,null]),responseSnapshotHash:a.responseSnapshotHash,
      evidenceSummary:'合成作品证据摘要供本回归验证评阅使用。'})
    expect(resolveTeacherRatings(a,[allMissing('FIRST'),allMissing('SECOND'),allMissing('ADJUDICATOR')])).toMatchObject({
      state:'RATING_PENDING',reason:'INSUFFICIENT_RATING',final:null,observedMax:null,adjudicated:true})
    const blank=makeWork([{...source,fields:{observation:' '}}],'A')
    const noResponse=(role:'FIRST'|'SECOND')=>({...independent(blank,role),dimensions:Object.fromEntries(ids.map(id=>[id,unavailable]))})
    expect(resolveTeacherRatings(blank,[noResponse('FIRST'),noResponse('SECOND')])).toMatchObject({reason:'INSUFFICIENT_RATING',final:null})
    const {responseSnapshotHash:_,...definition}=a
    const known=bindTeacherRatingWork({...definition,dimensions:a.dimensions.map((d,i)=>i===3?{...d,requiredNullReason:'NO_RESPONSE'}:d)})
    expect(resolveTeacherRatings(known,[independent(known,'FIRST'),independent(known,'SECOND')])).toMatchObject({
      state:'FINAL',ratedDimensions:3,observedMax:9})
  })

  it('uses jointly ratable dimensions and preserves disagreements about missing evidence',()=>{
    expect(resolveTeacherRatings(work,[seat('FIRST',[2,2,3,null]),seat('SECOND',[2,2,3,2])])).toMatchObject({
      state:'ADJUDICATION_PENDING',reason:'RATER_MISSINGNESS_DISAGREEMENT',meanAbsoluteDifference:0,final:null})
    expect(resolveTeacherRatings(work,[seat('FIRST',[2,2,2,null]),seat('SECOND',[2,3,2,null])])).toMatchObject({
      state:'FINAL',meanAbsoluteDifference:1/3,final:[2,2.5,2,null],observedMax:9,targetMax:12,complete:false})
    const partial=resolveTeacherRatings(work,[seat('FIRST',[2,2,2,null]),seat('SECOND',[2,3,2,null])])
    expect(partial.finalDecisions?.[3]).toEqual({dimensionId:'revision',score:null,nullReason:'NO_RESPONSE'})
    const a=seat('FIRST',[null,null,null,null]),b=seat('SECOND',[null,null,null,null])
    expect(resolveTeacherRatings(work,[a,b])).toMatchObject({reason:'INSUFFICIENT_RATING',final:null,earned:null})
    b.dimensions.action={...unavailable,nullReason:'NO_OPPORTUNITY'}
    expect(resolveTeacherRatings(work,[a,b])).toMatchObject({reason:'TECHNICAL_REVIEW',final:null})
  })
})
