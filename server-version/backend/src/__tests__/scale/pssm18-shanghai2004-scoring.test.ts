import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { renderDeclaredReport } from '../../modules/measurement-content/report-renderer'
import { reportTemplateSchema, validateReportTemplateBindings } from '../../modules/measurement-content/report-template'
import {
  parameterPayloadSchema,
  standardReportPayloadEnvelopeSchema,
} from '../../modules/scale/component-import/contract'
import {
  assertDeclaredScaleArtwork,
  checkDeclaredScaleImport,
  checkDeclaredScaleReleases,
} from '../../modules/scale/declarative/check'
import parameters from '../../modules/scale/instruments/pssm18_shanghai2004_zh_cn/draft/1.0.0-no-reference.json'
import reportDraft from '../../modules/scale/instruments/pssm18_shanghai2004_zh_cn/draft/1.0.0-student-illustrated.json'
import plan from '../../modules/scale/instruments/pssm18_shanghai2004_zh_cn/1.0.0/scoring-plan.json'
import { SCALE_INSTRUMENT_REGISTRY } from '../../modules/scale/onboarding/instrument-registry'
import { scaleDefinitionSchema, validateScaleDefinition } from '../../modules/scale/scale-definition'
import { ScaleAnswerValidationError, scoreScale } from '../../modules/scale/scale-scoring'
import type { Triplet } from '../../modules/survey/standard-triplet.model'

const key = 'pssm18_shanghai2004_zh_cn'
const contentVersion = '1.0.0'
const instrumentsRoot = resolve(__dirname, '../../modules/scale/instruments')
const repoRoot = resolve(instrumentsRoot, '../../../../../..')
const reversePositions = new Set([3, 6, 9, 12, 16])
const fixtureItems = Array.from({ length: 18 }, (_, index) => ({
  itemCode: `q${String(index + 1).padStart(2, '0')}`,
  content: `Synthetic item ${index + 1}`,
  sortOrder: index + 1,
  responseSetKey: 'mock-response-set',
}))

// No licensed wording is needed to exercise the same scoring engine that runs an imported scale.
const definition = scaleDefinitionSchema.parse({
  schemaVersion: 2,
  respondentType: 'SELF',
  source: {},
  license: { status: 'unknown', redistribution: 'unknown' },
  display: { randomizeItems: false },
  responseSets: [{
    key: 'mock-response-set',
    options: plan.responseValues.map(value => ({ value, score: value, label: String(value) })),
  }],
  items: fixtureItems,
  scoring: plan.scoring,
  report: reportDraft.report,
  referencePolicy: parameters.referencePolicy,
})

const answers = (valueAt: (position: number) => number) => fixtureItems.map(({itemCode}, index) => ({
  itemCode,
  responseValue: valueAt(index + 1),
}))

describe('PSSM-18 Shanghai 2004 intake', () => {
  it('scores the six-point version with the five source reverse positions', () => {
    expect(validateScaleDefinition(definition).issues.filter(issue => issue.severity === 'error')).toEqual([])
    const floor = scoreScale(definition, answers(position => reversePositions.has(position) ? 6 : 1))
    const ceiling = scoreScale(definition, answers(position => reversePositions.has(position) ? 1 : 6))
    expect(floor.quality.status).toBe('interpretable')
    expect(floor.scores).toEqual([expect.objectContaining({
      key: 'school_belonging_mean', value: 1, range: { min: 1, max: 6 }, displayPrecision: 2,
    })])
    expect(ceiling.scores[0].value).toBe(6)
    expect(scoreScale(definition, answers(() => 2)).scores[0].value).toBeCloseTo(51 / 18, 10)
  })

  it('does not produce scores for incomplete or invalid answer sheets', () => {
    const missing = scoreScale(definition, answers(() => 4).slice(1))
    expect(missing.quality.status).toBe('invalid')
    expect(missing.scores[0]).toMatchObject({ value: null, status: 'not_calculable', prorated: false })
    for (const invalid of [0, 7, 2.5]) {
      expect(() => scoreScale(definition, answers(() => invalid))).toThrow(ScaleAnswerValidationError)
    }
  })

  it('renders only the observed metric and neutral illustration for student audiences', () => {
    const template = reportTemplateSchema.parse(reportDraft.template)
    const parameterPayload = parameterPayloadSchema.parse({
      referencePolicy: parameters.referencePolicy, references: parameters.references,
    })
    expect(parameterPayload).toEqual({ referencePolicy: { type: 'none' }, references: [] })
    expect(parameters).toMatchObject({
      toolKey: key, contentVersion, scoringVersion: plan.scoring.scoringVersion, version: reportDraft.parameterVersion,
    })
    const envelope = standardReportPayloadEnvelopeSchema.parse({
      definition: reportDraft.report,
      parameterVersion: parameters.version,
      reportVisibility: reportDraft.reportVisibility,
      template,
    })
    expect(envelope.definition.interpretations).toEqual([
      expect.objectContaining({ source: { type: 'score_only' }, bands: [] }),
    ])
    validateReportTemplateBindings(template, definition.scoring.scores.map(score => score.key), [])
    assertDeclaredScaleArtwork({ toolKey: key, instrumentVersion: contentVersion, definition, template } as Triplet, repoRoot)
    const total = scoreScale(definition, answers(() => 2)).scores[0]
    const facts = [{ metricKey: total.key, value: total.value, unit: 'mean', status: 'INTERPRETABLE' as const }]
    const student = renderDeclaredReport(template, facts, [], reportDraft.reportVisibility.audiences.respondent)
    expect(student.artworkKey).toBe(reportDraft.report.artworkKey)
    expect(student.limitations).toContainEqual(expect.stringContaining('上海六年级初中入学阶段'))
    expect(student.blocks).toContainEqual(expect.objectContaining({
      type: 'CHART', metrics: [expect.objectContaining({ value: total.value })],
    }))
    for (const audience of ['teacher', 'researcher'] as const) {
      expect(renderDeclaredReport(template, facts, [], reportDraft.reportVisibility.audiences[audience])).toMatchObject({ blocks: [] })
    }
  })

  it('appears in the instrument catalog without becoming an executable release or trial', () => {
    const candidate = SCALE_INSTRUMENT_REGISTRY.getSource(key, contentVersion)
    expect(candidate?.candidatePreview?.status).toBe('CATALOG_ONLY')
    expect(candidate?.catalog.population).toMatchObject({
      gradeRange: { minGrade: 6, maxGrade: 6 },
      populationNotes: expect.stringContaining('上海两所学校的125名六年级初中新生'),
    })
    expect(SCALE_INSTRUMENT_REGISTRY.getValidation(key, contentVersion)).toMatchObject({ valid: true })
    expect(SCALE_INSTRUMENT_REGISTRY.listCatalogEntries()).toContainEqual(expect.objectContaining({
      catalogStatus: 'CANDIDATE', identity: expect.objectContaining({ instrumentKey: key, instrumentVersion: contentVersion }),
    }))
    expect(SCALE_INSTRUMENT_REGISTRY.getExecutable(key, contentVersion)).toBeUndefined()
    expect(SCALE_INSTRUMENT_REGISTRY.getRuntimePolicy(key, contentVersion)).toBeUndefined()
    expect(checkDeclaredScaleReleases(instrumentsRoot, { toolKeys: [key], repoRoot })).toEqual([])
    expect(() => checkDeclaredScaleImport(instrumentsRoot, key, contentVersion, parameters.version, reportDraft.version))
      .toThrow('缺少可执行的精确 C/P/R 组合')
  })
})
