import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { developmentManifestV1 } from '../../modules/student-development/plans'
import { describe, expect, it } from 'vitest'
import { projectDevelopmentDistribution, projectDevelopmentReport, type DevelopmentReportMetric,
  type DevelopmentReportSource, type DevelopmentReportUnit } from '../../modules/student-development/reports/projection'
import { developmentReportText, developmentReportV1 } from '../../modules/student-development/reports/report-content'

const metric = (metricId: string, value: number | null, unit = '1-5', n = 4): DevelopmentReportMetric => ({
  metricId, value, unit, label: metricId, direction: 'descriptive', numerator: value !== null ? value * n : null,
  denominator: n, plannedN: 4, presentedN: 4, answeredN: n, validN: n,
  exclusions: [], qualityStatus: value === null ? 'NOT_ESTIMABLE' : 'OK', evidenceIds: ['synthetic-private-provenance'],
  preciseVersion: '1.0.0', referenceId: null, applicability: 'synthetic', calculationVersion: '1.0.0',
})
const unit = (tool: string, metrics: DevelopmentReportMetric[]): DevelopmentReportUnit => ({
  slot: tool, tool, title: tool, phase: 'self', form: 'fixed', sourceRole: 'student', required: true,
  exactVersion: '1.0.0', quality: 'OK', metrics, summary: [],
})
const report = (planKey: string, units: DevelopmentReportUnit[]): DevelopmentReportSource => ({
  scope: { planKey, band: 'G79', version: '1.0.0', subject: 'mathematics', role: 'student' },
  report: developmentReportV1, date: '2026-11-30T06:00:00Z', title: '合成报告', units,
})

describe('S6 exact student-development projections', () => {
  it('retains the declaration, report binding, and scale C observation windows used by v1 publications', () => {
    expect(canonicalHash(developmentManifestV1)).toBe('e62dd5ed6dc56cc41b59367156ee86d00a52ca0fe98d743f5dfd14dde4d817c7')
    expect(developmentReportV1.identity).toEqual({ key: 'eduK12-student-development', version: '1.0.0',
      digest: '210af0defbd8f1b47c051f2e4bf5e7729a76603a08ab879dcc28dcbb8822fbcd' })
    const originalScales = new URL('../../modules/student-development/materials/original_scales.json', import.meta.url)
    expect(createHash('sha256').update(readFileSync(originalScales)).digest('hex'))
      .toBe('0d0028a5b10a46bd3fac472d3fc8cf662258c7c038ed14c97c37c98b3c1d94d6')
  })
  it('preserves zero, missing observations and independent domains in four types of output', () => {
    const source = report('G_A', [unit('G01', [metric('totalAccuracy', 0, 'ratio', 12)]),
      unit('G03', [metric('totalAccuracy', null, 'ratio', 2)])])
    const student = projectDevelopmentReport(source, { audience: 'STUDENT' })
    expect(student?.units[0].metrics[0]).toMatchObject({ value: 0, denominator: 12, referenceId: null })
    expect(student?.units[1].metrics[0]).toMatchObject({ value: null, denominator: 2 })
    expect(JSON.stringify(student)).not.toContain('synthetic-private-provenance')
    expect(projectDevelopmentReport(source, { audience: 'PROFESSIONAL' })?.units[0].metrics[0]).toHaveProperty('evidenceIds')
    expect(projectDevelopmentReport(source, { audience: 'RESEARCHER' })?.header).toMatchObject({ audience: 'RESEARCHER', reference: null })
    expect(projectDevelopmentReport(source, { audience: 'PARENT' })).toBeNull()
    expect(projectDevelopmentReport(source, { audience: 'PARENT', share: { audience: 'PARENT', action: '合成教育建议' } }))
      .toMatchObject({ units: [], actions: ['合成教育建议'] })
  })
  it('applies motivation priority and keeps the self-report/behavior discrepancy professional', () => {
    const t = developmentReportText.motivation
    const source = report('M_A', [
      unit('stu_expect_value_cost_v1', [metric('expectancy', 2), metric('utility', 4.3),
        metric('effort_cost', 4), metric('opportunity_cost', 4.5), metric('emotion_cost', null, '1-5', 2)]),
      unit('stu_srl_v1', [metric('monitoring', 4)]), unit('M03', [metric('calibrationBiasPP', -20, 'pp', 24)]),
    ])
    expect(projectDevelopmentReport(source, { audience: 'STUDENT' })?.actions).toEqual([t.cost, t.expectancy])
    expect(projectDevelopmentReport(source, { audience: 'TEACHER' })?.actions).toEqual([t.cost, t.expectancy])
    expect(projectDevelopmentReport(source, { audience: 'PROFESSIONAL' })?.actions).toEqual([t.cost, t.expectancy, t.monitoring])
  })
  it('withholds health scores and professional details from staff and research disclosures', () => {
    const source = report('H_A', [unit('stu_school_context_v1', [metric('load', 4.3), metric('safety', null, '1-5', 2)])])
    const share = { audience: 'TEACHER' as const, action: developmentReportText.teacherSupport }
    expect(projectDevelopmentReport(source, { audience: 'RESEARCHER' })).toBeNull()
    expect(projectDevelopmentReport(source, { audience: 'TEACHER' })).toBeNull()
    const teacher = projectDevelopmentReport(source, { audience: 'TEACHER', share, professionalDetail: 'synthetic-private' })
    expect(teacher).toMatchObject({ units: [], actions: [share.action] })
    expect(teacher).not.toHaveProperty('professionalDetail')
    expect(projectDevelopmentReport(source, { audience: 'STUDENT' })?.notes).toContain(developmentReportText.noScreening)
  })
  it('suppresses n=19, complementary cells and hidden missingness', () => {
    expect(projectDevelopmentDistribution(Array(19).fill(4))).toEqual({ status: 'SUPPRESSED' })
    expect(projectDevelopmentDistribution(Array(20).fill(4))).toMatchObject({ status: 'AVAILABLE', valid: 20 })
    expect(projectDevelopmentDistribution([2, ...Array(20).fill(4)])).toEqual({ status: 'SUPPRESSED' })
    expect(projectDevelopmentDistribution([null, ...Array(20).fill(4)])).toEqual({ status: 'SUPPRESSED' })
    expect(projectDevelopmentDistribution([...Array(20).fill(2), ...Array(20).fill(4)])).toEqual({
      status: 'AVAILABLE', valid: 40, bins: { lower: 20, middle: 0, higher: 20, missing: 0 },
    })
  })
})
