import { z } from 'zod'
import { StudentDevelopmentError } from '../plans'

export const supportPlanKey = z.enum(['H_A', 'H_C_T', 'H_C_P', 'H_C_REVIEW'])
export type SupportPlanKey = z.infer<typeof supportPlanKey>
const id = z.string().min(1).max(160)
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const utc = z.string().datetime()
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const windowSchema = z.object({ day, opensAt: utc, closesAt: utc }).strict()

export const supportPolicySchema = z.object({
  ownerId: id, backupId: id, contactChannel: z.string().trim().min(1).max(150),
  emergencyChannel: z.string().trim().min(1).max(150), schoolYearId: id,
  yearBeginsAt: utc, yearEndsAt: utc, windows: z.array(windowSchema).min(2).max(600),
  approvalRef: id, consentVersion: id, disclosureHash: hash,
}).strict().superRefine((value, ctx) => {
  const start = Date.parse(value.yearBeginsAt), end = Date.parse(value.yearEndsAt)
  let previous = start
  let previousDay = ''
  const invalid = value.windows.some(window => {
    const open = Date.parse(window.opensAt), close = Date.parse(window.closesAt)
    const bad = open < previous || close <= open || close > end || window.day < previousDay
    previous = close
    previousDay = window.day
    return bad
  })
  if (value.ownerId === value.backupId || end <= start || invalid || new Set(value.windows.map(window => window.day)).size < 2)
    ctx.addIssue({ code: 'custom', message: '负责人、备用人或学校服务时间无效' })
})
export type SupportPolicy = z.infer<typeof supportPolicySchema>
const fail = (): never => { throw new StudentDevelopmentError('NO_SUPPORT_OWNER') }

export function supportDeadlines(policy: SupportPolicy, now: Date) {
  const time = now.getTime()
  if (time < Date.parse(policy.yearBeginsAt) || time >= Date.parse(policy.yearEndsAt)) return fail()
  const usable = policy.windows.flatMap(window => {
    const open = Math.max(time, Date.parse(window.opensAt))
    const close = Date.parse(window.closesAt)
    return close > open ? [{ ...window, open, close }] : []
  })
  const firstDay = usable[0]?.day
  if (!firstDay) return fail()
  const nextSchoolDay = usable.find(window => window.day > firstDay)?.day
  if (!nextSchoolDay) return fail()
  let remaining = 4 * 60 * 60_000
  let ackDueAt: Date | undefined
  for (const window of usable) {
    if (window.close - window.open >= remaining) {
      ackDueAt = new Date(window.open + remaining)
      break
    }
    remaining -= window.close - window.open
  }
  const nextDayWindows = usable.filter(window => window.day === nextSchoolDay)
  const lastNextDay = nextDayWindows[nextDayWindows.length - 1]
  if (!ackDueAt || !lastNextDay) return fail()
  return { ackDueAt, contactDueAt: new Date(lastNextDay.close) }
}

export const supportStatus = z.enum(['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS', 'CLOSED', 'TRANSFERRED'])
type Status = z.infer<typeof supportStatus>
export const supportTransitionSchema = z.object({
  requestId: id, expectedRevision: z.number().int().min(1),
  status: supportStatus.exclude(['OPEN']),
  confirmation: z.enum(['STUDENT_WITHDREW', 'SUPPORT_CONFIRMED', 'HANDOFF_CONFIRMED']).optional(),
  handoffRef: id.optional(),
}).strict()
export type SupportTransition = z.infer<typeof supportTransitionSchema>

export function assertSupportTransition(status: Status, input: SupportTransition, withdrawalRequested = false) {
  const withdrawn = input.status === 'CLOSED' && input.confirmation === 'STUDENT_WITHDREW'
  const valid = withdrawalRequested ? withdrawn && ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS'].includes(status)
    : (status === 'OPEN' && input.status === 'ACKNOWLEDGED')
    || (status === 'ACKNOWLEDGED' && input.status === 'IN_PROGRESS')
    || (status === 'IN_PROGRESS' && (input.status === 'CLOSED' || input.status === 'TRANSFERRED'))
  const confirmationValid = input.status === 'CLOSED' ? input.confirmation === 'SUPPORT_CONFIRMED' || input.confirmation === 'STUDENT_WITHDREW'
    : input.status === 'TRANSFERRED' ? input.confirmation === 'HANDOFF_CONFIRMED' && Boolean(input.handoffRef)
      : input.confirmation === undefined
  if (!valid || !confirmationValid || (input.status !== 'TRANSFERRED' && input.handoffRef !== undefined))
    throw new StudentDevelopmentError('REPORT_RESTRICTED')
}
