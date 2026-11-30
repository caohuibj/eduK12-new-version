import type { Prisma } from '@prisma/client'
import type { LoadedCompositeFinalFacts } from '../../assessment-runtime/composite-final.reader'
import { StudentDevelopmentError } from '../plans'
import { itemOrdinal } from '../specialty/materials'
import { readFinalWorkReviewOutcome } from '../specialty/work-review.service'
import type { DevelopmentReportAudience, DevelopmentReportMetric, DevelopmentReportUnit } from './projection'
import type { developmentReportText } from './report-content'
import { developmentReportFromFinal } from './source'

type Outcome = Awaited<ReturnType<typeof readFinalWorkReviewOutcome>>

export function projectReviewedWork(unit: DevelopmentReportUnit, outcome: Outcome, observation: {
  submitted: number; planned: number; presented: number; limited: boolean
}, audience: DevelopmentReportAudience, text: typeof developmentReportText): DevelopmentReportUnit {
  const reviewed = outcome.items.filter(item => item.status === 'REVIEWED' && item.resolved)
  if (outcome.items.length > observation.submitted || outcome.items.some(item => (unit.tool === 'G05') !== (item.stage === 'FORMAL')))
    throw new StudentDevelopmentError('REFERENCE_MISMATCH')
  if (reviewed.length !== observation.submitted) {
    return { ...unit, quality: 'PENDING_REVIEW', summary: [text.pendingReview], metrics: [] }
  }
  const { math, diverge, revise, design } = outcome.summary
  const quality = observation.limited ? 'PARTIAL' : 'OK'
  const evidenceIds = reviewed.map(item => item.artifactDigest)
  const metrics: DevelopmentReportMetric[] = []
  function add(key: string, label: string, value: number | null, validN: number, plannedN: number,
    options: { unit?: string; numerator?: number; denominator?: number; evidenceIds?: string[] } = {},
  ) {
    metrics.push({ metricId: key, label, value, unit: options.unit ?? 'score', direction: 'descriptive',
      numerator: options.numerator ?? null, denominator: options.denominator ?? validN, validN, plannedN,
      presentedN: null, answeredN: null, exclusions: [], qualityStatus: value === null ? 'NOT_ESTIMABLE' : quality,
      evidenceIds: options.evidenceIds ?? evidenceIds, preciseVersion: unit.exactVersion,
      referenceId: null, applicability: unit.phase, calculationVersion: outcome.rubricVersion })
  }
  const summary: string[] = []
  if (unit.tool === 'G05') {
    add('reviewedMathRatio', '已复核数学论证得分率', math.ratio, math.reviewed, observation.planned, { unit: 'ratio',
      ...(math.ratio === null ? {} : { numerator: math.points, denominator: math.maximum }) })
    if (math.ratio !== null) summary.push(text.feedback.taskTexts.G05.replace('{points}', String(math.points)).replace('{maxPoints}', String(math.maximum)))
    if (audience !== 'RESEARCHER') for (const item of reviewed) {
      const ordinal = itemOrdinal(item.itemId)
      const points = Object.values(item.resolved!).reduce<number>((sum, score) => sum + Number(score), 0)
      add('mathItem' + ordinal, '第 ' + ordinal + ' 题得分（满分 4）', points, 1, 1, { evidenceIds: [item.artifactDigest] })
      if (audience === 'PROFESSIONAL' || audience === 'TEACHER') {
        for (const [key, value] of Object.entries(item.resolved!)) {
          add('mathItem' + ordinal + '.' + key, '第 ' + ordinal + ' 题 · 判点 ' + key.slice(5), Number(value), 1, 1,
            { evidenceIds: [item.artifactDigest] })
        }
      }
    }
  } else {
    const perStage = observation.planned / 3
    add('fluency', '创意生成 · 流畅性', diverge.fluency, diverge.reviewed, perStage)
    add('flexibility', '创意生成 · 灵活性', diverge.flexibility, diverge.reviewed, perStage)
    add('novelty', '创意生成 · 新意', diverge.novelty, diverge.noveltyN, perStage)
    const criteria: Record<string, string> = { issue: '问题识别', fit: '目标适配', improvement: '改进', test: '检验',
      diversity: '方案差异', constraints: '约束', reasoning: '理由' }
    for (const [stage, label, scores] of [['revise', '修订', revise], ['design', '约束设计', design]] as const) {
      for (const [criterion, row] of Object.entries(scores)) {
        add(stage + '.' + criterion, label + ' · ' + criteria[criterion], row.mean, row.reviewed, perStage)
      }
    }
    summary.push(text.feedback.taskTexts.G07)
  }
  return { ...unit, quality, summary, metrics }
}

/** Invoked after the caller checks this execution's current audience, disclosure grant and both consents. */
export async function reviewedDevelopmentReport(tx: Prisma.TransactionClient, final: LoadedCompositeFinalFacts, audience: DevelopmentReportAudience) {
  const source = await developmentReportFromFinal(tx, final)
  if (audience === 'PARENT') return source
  const units = await Promise.all(source.units.map(async unit => {
    if (unit.quality !== 'PENDING_REVIEW' || (unit.tool !== 'G05' && unit.tool !== 'G07')) return unit
    const fact = final.facts.units[unit.slot]
    if (unit.sourceRole !== 'school_proctor' || !final.meta.organizationId || fact?.unitType !== 'COGNITIVE')
      throw new StudentDevelopmentError('REFERENCE_MISMATCH')
    const { submittedN, plannedN, presentedN } = fact.metrics
    if (typeof submittedN !== 'number' || !Number.isSafeInteger(submittedN) || !submittedN
      || typeof plannedN !== 'number' || typeof presentedN !== 'number' || submittedN > presentedN || presentedN > plannedN)
      throw new StudentDevelopmentError('REFERENCE_MISMATCH')
    let outcome: Outcome
    try {
      outcome = await readFinalWorkReviewOutcome(tx, { ...final.meta, organizationId: final.meta.organizationId,
        slotKey: unit.slot, scoringVersion: fact.scoringVersion })
    } catch (cause) {
      if (cause instanceof Error && 'code' in cause && cause.code === 'WORK_REVIEW_DENIED')
        throw new StudentDevelopmentError('REPORT_RESTRICTED')
      throw cause
    }
    return projectReviewedWork(unit, outcome, { submitted: submittedN, planned: plannedN, presented: presentedN,
      limited: fact.quality.flags.limited === true || submittedN < plannedN }, audience, source.report.text)
  }))
  return { ...source, units }
}
