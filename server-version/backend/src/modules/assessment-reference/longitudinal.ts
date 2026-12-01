import {gradeLevelSchema,sexAtBirthSchema} from '../assessment-context/context'
import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import { referenceSetHash } from '../assessment-runtime/reference-binding'
import { referenceSchoolStages, type ReferenceGovernanceV1 } from './governance'
import { matchReferencePopulation, resolveAssessmentReference, type AssessmentReferenceSetDefinition, type ReferenceContext, type ReferenceKind, type ResolvedScaleReference } from './reference'
export type ReferenceResolutionMode = 'ORIGINAL' | 'TIME_MATCHED' | 'LATER_REFERENCE'
export interface ScaleReferenceIdentityV1 {
 instrumentKey:string; instrumentVersion:string; scoringVersion:string; measurementHash:string
 subjectKey:string; locale:string; schoolStage:ReferenceGovernanceV1['schoolStage']; scoreKey:string
 direction:string; range:{min:number;max:number}; reportVersion:string
 frozenContext?:FrozenLongitudinalContext
 originalReferenceKind?:ReferenceKind
 originalReferenceVersion:string; originalReferenceHash:string
}
export interface LongitudinalReferencePoint { resultVersion:string; at:string; ordinal?:number; value:number|null; identity:ScaleReferenceIdentityV1 }
export interface LongitudinalReferenceSnapshotV1 {
 schemaVersion:1; resolutionMode:ReferenceResolutionMode; selectedReferenceVersions:string[]; sourceResultVersions:string[]
 generatedAt:string; sourceReportVersions:string[]; compatibilityDecision:string; explicitLatest:boolean
 points:Array<{resultVersion:string;ordinal?:number;rawValue:number|null;reference:ResolvedScaleReference|null}>
 snapshotHash:string
}
const sameStageScope = (left: ReferenceGovernanceV1['schoolStage'], right: ReferenceGovernanceV1['schoolStage']) =>
 left === right || (left === 'junior_secondary' && right === 'upper_secondary') || (left === 'upper_secondary' && right === 'junior_secondary')
const entryMatchesIdentity = (entry: AssessmentReferenceSetDefinition['entries'][number], id: ScaleReferenceIdentityV1) => {
 const g = entry.governance
 return entry.scoreKey === id.scoreKey && entry.instrumentVersion === id.instrumentVersion
  && entry.scoringVersion === id.scoringVersion && g?.measurementHash === id.measurementHash
  && g.subjectKey === id.subjectKey && g.locale === id.locale
  && (g.schoolStage === id.schoolStage || (g.crossStageReReferenceAllowed && sameStageScope(g.schoolStage, id.schoolStage)))
  && g.scoreRange.min === id.range.min && g.scoreRange.max === id.range.max
}
const entriesFor=(set:AssessmentReferenceSetDefinition,id:ScaleReferenceIdentityV1)=>set.instrumentType==='scale'&&set.instrumentKey===id.instrumentKey?set.entries.filter(e=>entryMatchesIdentity(e,id)):[]
// Only the two school stages can share a reference population across stages.
const compatible = (a: ScaleReferenceIdentityV1, b: ScaleReferenceIdentityV1) =>
 a.instrumentKey === b.instrumentKey && a.instrumentVersion === b.instrumentVersion && a.scoringVersion === b.scoringVersion
 && a.measurementHash === b.measurementHash && a.subjectKey === b.subjectKey && a.locale === b.locale
 && sameStageScope(a.schoolStage, b.schoolStage) && a.scoreKey === b.scoreKey && a.direction === b.direction
 && a.range.min === b.range.min && a.range.max === b.range.max
export function buildLongitudinalReferenceSnapshot(input:{points:LongitudinalReferencePoint[];references:AssessmentReferenceSetDefinition[];mode?:ReferenceResolutionMode;explicitLatest?:boolean;generatedAt:string}):LongitudinalReferenceSnapshotV1 {
 if(input.points.length<2 || input.points.some(p=>!scaleReferenceIdentitySchema.safeParse(p.identity).success || !Number.isFinite(Date.parse(p.at)) || (p.value!==null && !Number.isFinite(p.value))) || new Set(input.points.map(p=>p.resultVersion)).size!==input.points.length || !Number.isFinite(Date.parse(input.generatedAt))) throw new Error('LONGITUDINAL_SOURCE_INVALID')
 const points=[...input.points].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)),mode=input.mode??'LATER_REFERENCE'
 if(!['ORIGINAL','TIME_MATCHED','LATER_REFERENCE'].includes(mode)) throw new Error('LONGITUDINAL_MODE_INVALID')
 const original=(p:LongitudinalReferencePoint)=>{
  const r=input.references.find(r=>r.instrumentKey===p.identity.instrumentKey && r.referenceVersion===p.identity.originalReferenceVersion)
  if(!r || r.status==='DRAFT' || referenceSetHash(r)!==p.identity.originalReferenceHash) throw new Error('LONGITUDINAL_FROZEN_REFERENCE_INVALID')
  return r
 }
 points.forEach(original)
 // Ordinary generation is closed over references already attached to its measurements.
 // A subsequently imported, backdated reference must not change even the fallback path.
 const attached = points.map(original)
 const pool = input.explicitLatest ? input.references.filter(r=>r.status==='ACTIVE') : attached
 const contextFor=(p:LongitudinalReferencePoint):ReferenceContext=>({...p.identity.frozenContext,language:p.identity.locale})
 // Legacy identities may recover a kind only from their immutable original set.
 // Never infer it from candidate ordering or reinterpret an ambiguous history.
 const kindFor=(p:LongitudinalReferencePoint):ReferenceKind|undefined=>{
  if(p.identity.originalReferenceKind)return p.identity.originalReferenceKind
  const entries=entriesFor(original(p),p.identity)
  const matches=entries.filter(e=>matchReferencePopulation(e.population,contextFor(p))==='MATCH')
  const kinds=new Set((matches.length?matches:entries).map(e=>e.referenceKind))
  return kinds.size===1?[...kinds][0]:undefined
 }
 const effectiveAt = (r:AssessmentReferenceSetDefinition,p:LongitudinalReferencePoint) => {
  const entries=entriesFor(r,p.identity),kind=kindFor(p)
  if(!kind)return NaN
  // Match the projection's selected kind and real population; another window
  // cannot supply its effective date, and ambiguity must remain unavailable.
  const matches=entries.filter(e=>e.referenceKind===kind&&matchReferencePopulation(e.population,contextFor(p))==='MATCH')
  return matches.length===1?Date.parse(matches[0].governance!.effectiveFrom):NaN
 }
 const last = points[points.length-1]
 const candidates = [...pool].filter(r=>effectiveAt(r,last)<=Date.parse(input.generatedAt)).sort((a,b)=>effectiveAt(b,last)-effectiveAt(a,last))
 const later=mode==='LATER_REFERENCE' ? candidates.find(r=>points.every(p=>compatible(p.identity,last.identity) && kindFor(p)===kindFor(last) && effectiveAt(r,p)<=Date.parse(input.generatedAt))) : undefined
 const project=(p:LongitudinalReferencePoint,r:AssessmentReferenceSetDefinition):ResolvedScaleReference|null=>{
  const kind=kindFor(p)
  if(!kind) return null
  // Reinterpret the participant at measurement time; never manufacture a
  // matching age/grade from the candidate reference population. Old identities
  // without demographics remain readable but may be uninterpretable.
  const context=contextFor(p)
  return resolveAssessmentReference({instrumentType:'scale',instrumentKey:r.instrumentKey,instrumentVersion:p.identity.instrumentVersion,scoringVersion:p.identity.scoringVersion,selections:[{scoreKey:p.identity.scoreKey,referenceVersion:r.referenceVersion,referenceKind:kind}],references:[{...r,status:'ACTIVE',entries:entriesFor(r,p.identity)}],measurementHash:p.identity.measurementHash,score:{key:p.identity.scoreKey,value:p.value},context})[0]
 }
 const projected=points.map(p=>{
  const timeMatched=mode==='TIME_MATCHED' || (mode==='LATER_REFERENCE' && !later) ? [...pool].filter(r=>effectiveAt(r,p)<=Date.parse(p.at)).sort((a,b)=>effectiveAt(b,p)-effectiveAt(a,p))[0] : undefined
  return {resultVersion:p.resultVersion,...(p.ordinal!==undefined?{ordinal:p.ordinal}:{}),rawValue:p.value,reference:project(p,later??timeMatched??original(p))}
 })
 const payload={schemaVersion:1 as const,resolutionMode:mode,selectedReferenceVersions:[...new Set(projected.flatMap(p=>p.reference?[p.reference.referenceVersion]:[]))],sourceResultVersions:points.map(p=>p.resultVersion),generatedAt:input.generatedAt,sourceReportVersions:[...new Set(points.map(p=>p.identity.reportVersion))],compatibilityDecision:mode==='LATER_REFERENCE'?(later?'COMPATIBLE_LATER_REFERENCE':'FALLBACK_TIME_MATCHED'):mode,explicitLatest:input.explicitLatest===true,points:projected}
 // Quantize the display projection before JSONB persistence; source result hash retains exact scoring bytes.
 const stable=(v:any):any=>typeof v==='number'?Number(v.toFixed(8)):Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,stable(x)])):v
 const frozen=stable(payload) as typeof payload
 return {...frozen,snapshotHash:canonicalHash(frozen)}
}

export const frozenLongitudinalContextSchema=z.object({
 ageMonthsAtFreeze:z.number().int().min(0).max(1440).optional(),
 sexAtBirth:sexAtBirthSchema.optional(),gradeLevel:gradeLevelSchema.optional(),
 primaryLanguage:z.string().min(1).optional(),countryOrRegion:z.string().min(1).optional(),
}).strict()
export type FrozenLongitudinalContext=z.infer<typeof frozenLongitudinalContextSchema>
export function freezeLongitudinalContext(context:ReferenceContext):FrozenLongitudinalContext{
 return frozenLongitudinalContextSchema.parse(Object.fromEntries(
  ['ageMonthsAtFreeze','sexAtBirth','gradeLevel','primaryLanguage','countryOrRegion']
   .flatMap(key=>context[key as keyof ReferenceContext]===undefined?[]:[[key,context[key as keyof ReferenceContext]]])))
}
export const scaleReferenceIdentitySchema = z.object({
 instrumentKey:z.string().min(1),instrumentVersion:z.string().min(1),scoringVersion:z.string().min(1),measurementHash:z.string().regex(/^[a-f0-9]{64}$/),
 subjectKey:z.string().min(1),locale:z.string().min(1),schoolStage:z.enum(referenceSchoolStages),scoreKey:z.string().min(1),direction:z.string().min(1),
 originalReferenceKind:z.enum(['normative_distribution','criterion_threshold','descriptive_sample','theoretical_range']).optional(),
 frozenContext:frozenLongitudinalContextSchema.optional(),
 range:z.object({min:z.number().finite(),max:z.number().finite()}).strict().refine(r=>r.min<r.max),reportVersion:z.string().min(1),originalReferenceVersion:z.string().min(1),originalReferenceHash:z.string().regex(/^[a-f0-9]{64}$/)
}).strict()
