import type { DevelopmentReportEdition } from './report-content'
import type { StudentDevelopmentSelection } from '../plans'

export type DevelopmentReportAudience = 'STUDENT' | 'PARENT' | 'TEACHER' | 'PROFESSIONAL' | 'RESEARCHER'
export type DevelopmentReportQuality = 'OK' | 'PARTIAL' | 'NOT_ESTIMABLE' | 'PENDING_REVIEW'
  | 'REFERENCE_INAPPLICABLE' | 'PROTOCOL_DEVIATION' | 'WITHDRAWN'

export type DevelopmentReportMetric = {
  metricId: string; label: string; value: number | null; unit: string; direction: 'descriptive'
  numerator: number | null; denominator: number | null
  plannedN: number | null; presentedN: number | null; answeredN: number | null; validN: number | null
  exclusions: string[]; qualityStatus: DevelopmentReportQuality; evidenceIds: string[]
  preciseVersion: string; referenceId: null; applicability: string; calculationVersion: string
  feedback?: string; action?: string
}
export type DevelopmentReportUnit = {
  slot: string; tool: string; title: string; phase: string; form: 'A' | 'B' | 'fixed'
  date?: string
  sourceRole: StudentDevelopmentSelection['role']; required: boolean; exactVersion: string
  quality: DevelopmentReportQuality; metrics: DevelopmentReportMetric[]; summary: string[]
}
export type DevelopmentReportSource = {
  report: DevelopmentReportEdition; scope: StudentDevelopmentSelection; title: string; date: string; units: DevelopmentReportUnit[]
}
export type DevelopmentReportShare = {
  audience: 'PARENT' | 'TEACHER'
  action: string
}
export type DevelopmentReportContact = {
  delivered: boolean; withdrawalRequested: boolean; canWithdraw: boolean; contactChannel: string; emergencyChannel: string
}
export type DevelopmentReportOptions = {
  audience: DevelopmentReportAudience
  share?: DevelopmentReportShare
  contact?: DevelopmentReportContact
  professionalDetail?: unknown
}

const influence = (units: readonly DevelopmentReportUnit[], key: string, tool?: string) =>
  units.find(unit => (!tool || unit.tool === tool) && unit.metrics.some(row => row.metricId === key))
    ?.metrics.find(row => row.metricId === key && row.qualityStatus !== 'NOT_ESTIMABLE')
const low = (value: number | null | undefined) => typeof value === 'number' && value <= 2
const high = (value: number | null | undefined) => typeof value === 'number' && value >= 4

function motivationActions(units: readonly DevelopmentReportUnit[], professional: boolean, text: DevelopmentReportEdition['text']) {
  const read = (key: string) => influence(units, key)?.value
  const bias = influence(units, 'calibrationBiasPP', 'M03')
  return [
    (high(read('effort_cost')) || high(read('opportunity_cost'))) && text.motivation.cost,
    low(read('expectancy')) && (high(read('utility')) || high(read('attainment'))) && text.motivation.expectancy,
    high(read('performance_avoidance')) && text.motivation.avoidance,
    low(read('autonomy')) && text.motivation.autonomy,
    professional && high(read('monitoring')) && bias?.qualityStatus === 'OK' && bias.value !== null
      && Math.abs(bias.value) >= 20 && text.motivation.monitoring,
    high(read('uncertain')) && text.motivation.meaning,
  ].filter((entry): entry is string => typeof entry === 'string')
}

export function developmentReportDomain(scope: StudentDevelopmentSelection) {
  if (scope.planKey === 'H_E') return 'E'
  if (scope.planKey.startsWith('H_')) return 'H'
  return scope.planKey.startsWith('G_') ? 'G' : 'M'
}

export function projectDevelopmentReport(source: DevelopmentReportSource, options: DevelopmentReportOptions) {
  const { scope, title, date, report } = source
  const { text } = report
  const { audience } = options
  const domain = developmentReportDomain(scope)
  const header = { title, plan: scope.planKey, version: scope.version, band: scope.band, subject: scope.subject,
    audience, date, maturity: 'DRAFT_PILOT' as const, reference: null, templateVersion: report.identity.version }
  const approvedActionOnly = audience === 'PARENT' || (audience === 'TEACHER' && domain === 'H')
  if (approvedActionOnly) {
    if (options.share?.audience !== audience) return null
    return { header, boundary: text.header, units: [], status: 'SHARED_ACTION' as const, notes: [], actions: [options.share.action] }
  }
  // Isolated health reports require case-specific School authority upstream.
  if (domain === 'H' && audience === 'RESEARCHER') return null

  const professional = audience === 'PROFESSIONAL' || audience === 'RESEARCHER'
  const units = source.units.map(unit => ({
    ...unit,
    metrics: unit.metrics.map(metric => {
      if (audience === 'PROFESSIONAL') return metric
      const { evidenceIds: _evidence, action: _action, ...display } = metric
      return display
    }),
  }))
  const notes = domain === 'H' ? [text.noScreening, ...(audience === 'STUDENT' ? [text.studentHelp] : [])] : []
  if (source.units.some(unit => unit.quality === 'PENDING_REVIEW')) notes.push(text.pendingReview)
  if (source.units.some(unit => unit.required && ['PARTIAL', 'NOT_ESTIMABLE'].includes(unit.quality))) notes.push(text.insufficient)
  const prioritySupport = domain === 'H' ? source.units.flatMap(unit => unit.metrics.flatMap(metric => {
    if (!metric.action || metric.value === null) return []
    return (metric.metricId === 'load' ? high(metric.value) : low(metric.value)) ? [metric.action] : []
  })) : []
  const candidates = [
    ...(domain === 'M' ? motivationActions(source.units, professional, text) : []),
    ...prioritySupport,
    ...source.units.flatMap(unit => unit.metrics.flatMap(metric => metric.action && metric.value !== null ? [metric.action] : [])),
  ]
  const actions = [...new Set(candidates)].slice(0, 3)
  const status = source.units.some(unit => unit.required && unit.quality === 'PENDING_REVIEW') ? 'PENDING_REVIEW'
    : notes.includes(text.insufficient) ? 'PARTIAL' : 'COMPLETED'
  return {
    header, boundary: text.header, units, status, notes, actions,
    ...(domain === 'H' && audience === 'STUDENT' && options.contact ? { contact: options.contact } : {}),
    ...(audience === 'PROFESSIONAL' && domain === 'H' && options.professionalDetail ? { professionalDetail: options.professionalDetail } : {}),
  }
}

export const developmentGroupMinimum = 20

/** Each value represents one authorized member of the same fixed, closed cohort. */
export function projectDevelopmentDistribution(values: readonly (number | null)[]) {
  if (values.length < developmentGroupMinimum) return { status: 'SUPPRESSED' as const }
  const bins = { lower: 0, middle: 0, higher: 0, missing: 0 }
  for (const value of values) {
    if (value === null) bins.missing++
    else if (!Number.isFinite(value) || value < 1 || value > 5) return { status: 'SUPPRESSED' as const }
    else if (low(value)) bins.lower++
    else if (high(value)) bins.higher++
    else bins.middle++
  }
  // Publish a whole vector or suppress it. The cohort total, valid count and
  // remaining bins must never expose an omitted small cell by subtraction.
  const valid = values.length - bins.missing
  if (valid < developmentGroupMinimum || Object.values(bins).some(n => n > 0 && n < developmentGroupMinimum)) {
    return { status: 'SUPPRESSED' as const }
  }
  return { status: 'AVAILABLE' as const, valid, bins }
}
