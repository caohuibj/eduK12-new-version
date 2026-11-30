import { describe, expect, it } from 'vitest'
import { projectDevelopmentReport, type DevelopmentReportUnit } from '../../modules/student-development/reports/projection'
import { developmentReportText, developmentReportV1 } from '../../modules/student-development/reports/report-content'
import { projectReviewedWork } from '../../modules/student-development/reports/reviewed-work'
import { summarizeWorkEvidence } from '../../modules/student-development/specialty/work-scoring'

const unit: DevelopmentReportUnit = {
  slot: 'slot_2', tool: 'G05', title: '合成作品', phase: 'domain', form: 'B', sourceRole: 'school_proctor',
  required: true, exactVersion: 'fixture', quality: 'PENDING_REVIEW', metrics: [], summary: [],
}
const scope = { planKey: 'G_D_MATH', version: '1.0.0', band: 'G46', subject: 'general', role: 'school_proctor' } as const
type Outcome = Parameters<typeof projectReviewedWork>[1]

function outcome(items: Outcome['items']): Outcome {
  return { rubricVersion: '1.0.0', items, summary: summarizeWorkEvidence(items) }
}
const mathItem = (i: number): Outcome['items'][number] => ({
  stage: 'FORMAL', itemId: 'fixture-MATH-' + i, artifactDigest: 'private-digest-' + i, status: 'REVIEWED',
  resolved: { point1: 0, point2: 0, point3: 0, point4: 0 },
})

describe('reviewed work in a three-scenario report', () => {
  it('keeps an unassigned, single-rated or disputed required submission pending until every submitted work is resolved', () => {
    const observation = { submitted: 2, presented: 2, planned: 6, limited: true }
    for (const items of [[], [mathItem(1)], [mathItem(1), { ...mathItem(2), status: 'PENDING_REVIEW', resolved: null }]] as Outcome['items'][]) {
      const projected = projectReviewedWork(unit, outcome(items), observation, 'PROFESSIONAL', developmentReportText)
      expect(projected).toMatchObject({ quality: 'PENDING_REVIEW', summary: [developmentReportText.pendingReview], metrics: [] })
      expect(projectDevelopmentReport({ scope, report: developmentReportV1, title: 'Test', date: '2026-11-30', units: [projected] },
        { audience: 'PROFESSIONAL' })?.status).toBe('PENDING_REVIEW')
    }
  })

  it('uses the frozen G05 threshold and feedback, replacing the pending status but retaining skipped work and valid zeroes', () => {
    const evidence = outcome([1, 2, 3, 4].map(mathItem))
    const observation = { submitted: 4, presented: 6, planned: 6, limited: true }
    const projected = projectReviewedWork(unit, evidence, observation, 'STUDENT', developmentReportText)
    expect(projected.quality).toBe('PARTIAL')
    expect(projected.summary[0]).toContain('0/16')
    expect(projected.metrics.find(row => row.metricId === 'reviewedMathRatio')).toMatchObject({ value: 0, validN: 4, numerator: 0, denominator: 16 })
    const source = { scope, report: developmentReportV1, title: 'Test', date: '2026-11-30', units: [projected] }
    const student = projectDevelopmentReport(source, { audience: 'STUDENT' })
    expect(JSON.stringify(student)).not.toMatch(/point1|private-digest|fixture-MATH/)
    expect(projectDevelopmentReport(source, { audience: 'PARENT', share: { audience: 'PARENT', action: '分享的建议' } })?.units).toEqual([])
    const researcher = projectReviewedWork(unit, evidence, observation, 'RESEARCHER', developmentReportText)
    expect(researcher.metrics.map(row => row.metricId)).toEqual(['reviewedMathRatio'])
  })

  it('shows G07 dimensions separately for final reviews with enough observations, and no combined creativity score', () => {
    const items: Outcome['items'] = [1, 2].flatMap(i => [
      { stage: 'DIVERGE' as const, itemId: 'diverge-' + i, artifactDigest: 'd', resolved: { '0.valid': true, '0.category': '其他', '0.novelty': 2 } },
      { stage: 'REVISE' as const, itemId: 'revise-' + i, artifactDigest: 'r', resolved: { issue: i, fit: 0, improvement: i, test: i } },
      { stage: 'DESIGN' as const, itemId: 'design-' + i, artifactDigest: 's', resolved: { diversity: i, constraints: 2, reasoning: 0, test: i } },
    ].map(item => ({ ...item, status: 'REVIEWED' as const }))) as Outcome['items']
    const projected = projectReviewedWork({ ...unit, tool: 'G07' }, outcome(items),
      { submitted: 6, presented: 6, planned: 6, limited: false }, 'TEACHER', developmentReportText)
    expect(projected.quality).toBe('OK')
    expect(projected.metrics).toHaveLength(11)
    expect(projected.metrics.find(row => row.metricId === 'revise.issue')).toMatchObject({ value: 1.5, validN: 2 })
    expect(projected.metrics.find(row => row.metricId === 'design.reasoning')).toMatchObject({ value: 0, validN: 2 })
    expect(projected.metrics.find(row => row.metricId === 'novelty')).toMatchObject({ value: 2, validN: 2 })
  })
})
