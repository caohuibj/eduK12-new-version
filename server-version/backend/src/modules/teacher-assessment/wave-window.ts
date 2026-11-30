import type { z } from 'zod'
import { compareTeacherInstants, type CohortPlan, type longitudinalPolicy } from './wave-plan'

type Policy = z.infer<typeof longitudinalPolicy>
export type TeacherWave = keyof Policy['windows']
type Schedule = CohortPlan[number]

// Move the UTC hour without changing the original precision of the fractional second.
function shiftUtcHours(anchor:string,hours:number) {
  const date = new Date(Date.parse(anchor) + hours*3_600_000)
  const fraction = anchor.match(/(\.\d+)Z$/)?.[1] ?? ''
  return date.toISOString().replace(/\.\d{3}Z$/,fraction+'Z')
}

export function teacherWaveWindow(policy:Policy,schedule:Schedule,wave:TeacherWave) {
  const rule = policy.windows[wave]
  const usesStart = rule.anchor === 'trainingStartedAt'
  const actual = usesStart ? schedule.actualStart : schedule.actualEnd
  // Baseline participation opens before training. Keep the planned anchor explicit until the actual start is known.
  const anchor = actual ?? (usesStart && wave === 'T0' ? schedule.plannedStart : null)
  if (!anchor) return null
  return {wave,anchor,source:actual ? 'ACTUAL' as const : 'PLANNED' as const,
    windowStart:shiftUtcHours(anchor,rule.startHours),windowEnd:shiftUtcHours(anchor,rule.endHours)}
}
type Window = NonNullable<ReturnType<typeof teacherWaveWindow>>
export function classifyTeacherWave(window:Window,at:string,firstExposureAt:string|null) {
  const baseline = window.wave === 'T0'
  const exposed = baseline && firstExposureAt !== null && compareTeacherInstants(firstExposureAt,at) <= 0
  const status = exposed ? 'EXPOSED_LATE_BASELINE' : compareTeacherInstants(at,window.windowStart) < 0 ? 'EARLY' :
    compareTeacherInstants(at,window.windowEnd) > 0 ? 'LATE' : 'IN_WINDOW'
  const unverifiedBoundary = baseline && compareTeacherInstants(at,window.anchor) === 0 && firstExposureAt === null
  return {status,plannedWindowAnalysisEligible:status === 'IN_WINDOW' && window.source === 'ACTUAL' && !unverifiedBoundary}
}
