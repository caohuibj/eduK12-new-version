import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'

const wave = z.enum(['T0','T1','T2','T3'])
const form = z.enum(['A','B','C','D'])
const lesson = z.enum(['C-L01','C-L02'])
const window = z.object({ anchor:z.enum(['trainingStartedAt','trainingCompletedAt']),startHours:z.number().int(),endHours:z.number().int() })
const treatment = z.object({ order:z.array(lesson).length(2),SELF:lesson,ASSIGNED:lesson })
const policy = z.object({ windows:z.record(wave,window),latinSquare:z.array(z.array(form).length(4)).length(4),
  learningConditions:z.record(z.enum(['G0','G1','G2','G3']),treatment), storageTimezone:z.literal('UTC'), boundaryRule:z.string().min(1),
  allocation:z.string().min(1),primaryAttempt:z.string().min(1),comparisonDefault:z.literal('UNEQUATED_DESCRIPTIVE_ONLY') })
const activities = {T0:['C-RESOURCES'],T1:['C-REVISION'],T2:['C-RESOURCES'],T3:['C-RESOURCES']}
export function teacherWavePlan(scenario:'A'|'B'|'C', required:string[], longitudinal?:unknown) {
  if (scenario !== 'C') return {scenario, waves:{CORE:[...required]}} as const
  const rules = policy.parse(longitudinal)
  const waves = rules.latinSquare.map((row,g) => {
    if (new Set(row).size !== 4 || new Set(rules.latinSquare.map(r => r[g])).size !== 4) throw new Error('Invalid frozen form rotation')
    return wave.options.map((name,i) => ({wave:name,requiredOnline:['C-FORM-'+row[i],...activities[name]],
      humanEvidence:name === 'T2' || name === 'T3' ? ['C-PRACTICE'] : []}))
  })
  return {scenario,waves, rules, formsDeliveredPerWave:1} as const
}
export function frozenWavePlan(scopeRef:string,rules:ReturnType<typeof teacherWavePlan>) {
  const payload = {scopeRef,rules}
  return {ref:'sha256:'+canonicalHash(payload),payload}
}
