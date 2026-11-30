import assert from 'node:assert/strict'
import { canonicalHash } from '../src/modules/assessment-runtime/canonical'
import { bindTeacherRatingWork, resolveTeacherRatings, type TeacherMark, type TeacherRatingSeat } from '../src/modules/teacher-assessment/rating'

type Scenario='A'|'B'|'C'
type Values=Array<number|null>|Record<string,number|null>
type Example={id?:string;caseId?:string;fixtureId?:string;input?:Input;raw?:Input;expected:Record<string,unknown>}
type Input={itemId?:string;r1?:Values;r2?:Values;ratings?:Values[];rater1?:Values;rater2?:Values;adjudicator?:Values}
type Item={itemId:string;rubric?:{dimensionId:string}[]}
type Check=(id:string,actual:Record<string,unknown>,expected:Record<string,unknown>)=>void

export function checkTeacherRatings(scenario:Scenario|'common',examples:Example[],items:Item[],check:Check) {
  let count=0
  for (const row of examples) {
    const v=row.input??row.raw, id=row.id??row.caseId??row.fixtureId
    if (!v || !id) continue
    const raw=scenario==='common'?[v.r1,v.r2]:scenario==='A'?v.ratings:[v.rater1,v.rater2]
    if (!raw?.[0] || (scenario==='A' && !id.includes('-RATER-'))) continue
    const n=Object.keys(raw[0]).length
    const rubric=items.find(item=>item.itemId===v.itemId)?.rubric
    const ids=rubric?.map(d=>d.dimensionId)??Array.from({length:n},(_,i)=>'d'+(i+1))
    assert.equal(ids.length,n,id)
    const sourceKind='NATIVE_RESPONSE' as const,sourceRef='fixture-'+id,fieldId='work',quote='synthetic work'
    const frozen=bindTeacherRatingWork({workRef:id,itemId:v.itemId??id,scenario:scenario==='common'?'A':scenario,rubricVersion:'1.0.0',
      rubricHash:canonicalHash(rubric??ids),sources:[{sourceKind,sourceRef,sourceHash:canonicalHash({sourceRef,quote}),fields:{[fieldId]:quote}}],dimensions:ids.map(dimensionId=>({dimensionId,allowedNullReasons:['NO_RESPONSE']}))})
    const numeric=(values:Values)=>Array.isArray(values)?values:ids.map(k=>values[k])
    const seats=[...raw,v.adjudicator].flatMap((values,i):TeacherRatingSeat[]=>{
      if (!values) return []
      const scores=numeric(values)
      assert.equal(scores.length,ids.length,id)
      const incomplete=scenario==='common' && scores.some(score=>score===null)
      const dimensions:Record<string,TeacherMark>={}
      ids.forEach((key,j)=>{
        const score=scores[j]
        if (incomplete && score===null) return
        dimensions[key]={score,nullReason:score===null?'NO_RESPONSE':null,
          evidenceSpans:score===null?[]:[{sourceKind,sourceRef,fieldId,start:0,end:quote.length,quote}],
          ...(i===2 || scenario==='C'?{comment:'Synthetic dimension rationale'}:{})}
      })
      return [{raterId:'527dbfaa-b0bc-4796-b743-00000000000'+i,role:i===0?'FIRST':i===1?'SECOND':'ADJUDICATOR',state:incomplete?'DRAFT':'SUBMITTED',
        rubricVersion:'1.0.0',responseSnapshotHash:frozen.responseSnapshotHash,dimensions,
        ...(frozen.scenario==='A'?{evidenceSummary:'Summary of evidence in this synthetic response.'}:{})}]
    })
    const result=resolveTeacherRatings(frozen,seats), d=result.final
    const finalDimensions=scenario==='A' && d?Object.fromEntries(ids.map((k,i)=>[k,d[i]])):d
    const comparable=raw[1]?numeric(raw[0]).flatMap((left,i)=>{
      const right=numeric(raw[1]!)[i]
      return left===null || right===null?[]:[left-right]
    }):[]
    const difference=comparable.length?Math.abs(comparable.reduce((sum,n)=>sum+n,0)/comparable.length):null
    const facts={...result,status:result.state,scoringState:result.state==='FINAL'?'FINAL':result.state==='ADJUDICATION_PENDING'?'PROVISIONAL':'PENDING',
      validMax:result.observedMax,internalEarned:result.earned,internalMaximum:result.observedMax,finalDimensions,
      differenceOfMeans:difference,absoluteMeanDifference:difference,missingDimensions:d?d.filter(n=>n===null).length:null}
    // Report text, disclosure and aggregate eligibility are checked by the report layer.
    const presentationKeys=['reportCopy','casePercent','eligibleForModuleAggregate','displayPercent','publishedScore']
    const expected=Object.fromEntries(Object.entries(row.expected).filter(([key])=>!presentationKeys.includes(key)))
    for (const key of Object.keys(expected)) assert.ok(Object.prototype.hasOwnProperty.call(facts,key),id+'.'+key)
    assert.ok(Object.keys(expected).length,id)
    check(id,facts,expected)
    count++
  }
  return count
}
