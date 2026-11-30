import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'

export const cohortCode = z.string().trim().min(1).max(80)
const instant = z.iso.datetime()
export function compareTeacherInstants(left:string,right:string) {
  const ms = Date.parse(left)-Date.parse(right)
  if (ms !== 0) return Math.sign(ms)
  // Date only retains milliseconds. ISO fractions may carry database microseconds.
  const fraction = (value:string) => (value.match(/\.(\d+)Z$/)?.[1] ?? '').replace(/0+$/,'')
  const a=fraction(left), b=fraction(right)
  return a === b ? 0 : a < b ? -1 : 1
}
const cohortSchedule = z.object({
  cohortCode, plannedStart:instant, plannedEnd:instant, actualStart:instant.nullable(), actualEnd:instant.nullable(),
}).strict().refine(s => compareTeacherInstants(s.plannedStart,s.plannedEnd) <= 0 &&
  (s.actualEnd === null || (s.actualStart !== null && compareTeacherInstants(s.actualStart,s.actualEnd) <= 0)))
export const cohortPlanSchema = z.array(cohortSchedule).min(1)
  .refine(rows => new Set(rows.map(row => row.cohortCode)).size === rows.length)
export type CohortPlan = z.infer<typeof cohortPlanSchema>

const wave = z.enum(['T0','T1','T2','T3'])
const form = z.enum(['A','B','C','D'])
const lesson = z.enum(['C-L01','C-L02'])
const window = z.object({ anchor:z.enum(['trainingStartedAt','trainingCompletedAt']),startHours:z.number().int(),endHours:z.number().int() })
const treatment = z.object({ order:z.array(lesson).length(2),SELF:lesson,ASSIGNED:lesson })
export const longitudinalPolicy = z.object({ windows:z.record(wave,window),latinSquare:z.array(z.array(form).length(4)).length(4),
  learningConditions:z.record(z.enum(['G0','G1','G2','G3']),treatment), storageTimezone:z.literal('UTC'), boundaryRule:z.string().min(1),
  allocation:z.string().min(1),primaryAttempt:z.string().min(1),comparisonDefault:z.literal('UNEQUATED_DESCRIPTIVE_ONLY') })
const activities = {T0:['C-RESOURCES'],T1:['C-REVISION'],T2:['C-RESOURCES'],T3:['C-RESOURCES']}
export function teacherWavePlan(scenario:'A'|'B'|'C', required:string[], longitudinal?:unknown) {
  if (scenario !== 'C') return {scenario, waves:{CORE:[...required]}} as const
  const rules = longitudinalPolicy.parse(longitudinal)
  const waves = rules.latinSquare.map((row,g) => {
    if (new Set(row).size !== 4 || new Set(rules.latinSquare.map(r => r[g])).size !== 4) throw new Error('Invalid frozen form rotation')
    return wave.options.map((name,i) => ({wave:name,requiredOnline:['C-FORM-'+row[i],...activities[name]],
      humanEvidence:name === 'T2' || name === 'T3' ? ['C-PRACTICE'] : []}))
  })
  return {scenario,waves, rules, formsDeliveredPerWave:1} as const
}
export function frozenWavePlan(scopeRef:string,rules:ReturnType<typeof teacherWavePlan>,cohortPlan?:CohortPlan,practiceHash?:string) {
  const payload = {scopeRef,rules,...(practiceHash ? {practiceHash} : {}),...(rules.scenario === 'C' && cohortPlan ? {cohortPlan} : {})}
  return {ref:'sha256:'+canonicalHash(payload),payload}
}
