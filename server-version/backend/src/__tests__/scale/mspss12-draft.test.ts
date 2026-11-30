import assert from 'node:assert/strict'
import { test } from 'vitest'
import { resolve } from 'node:path'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { compileStandardCombinationReport } from '../../modules/measurement-content/standard-combination'
import { computeDeclaredStandardTrial } from '../../modules/survey/standard-triplet.trial'
import type { Axis, Part, Triplet } from '../../modules/survey/standard-triplet.model'
import { toolReference } from '../../modules/survey/tool-reference'
import { parameterPayloadSchema } from '../../modules/scale/component-import/contract'
import { assertDeclaredScaleArtwork } from '../../modules/scale/declarative/check'
import { validateAudienceReport } from '../../modules/scale/library/audience-report-gate'
import { parseScaleInstrumentSourceSchema } from '../../modules/scale/onboarding/schema'
import { scaleReportVisibilitySchema } from '../../modules/scale/policy/schema'
import {
  scaleDefinitionSchema,
  scaleReportDefinitionSchema,
  validateScaleDefinition,
} from '../../modules/scale/scale-definition'
import { scoreScale } from '../../modules/scale/scale-scoring'
import source from '../../modules/scale/instruments/mspss12_en/1.0.0/source.json'
import releaseManifest from '../../modules/scale/instruments/mspss12_en/releases.json'
import parameters from '../../modules/scale/instruments/mspss12_en/draft/1.0.0-descriptive.json'
import report from '../../modules/scale/instruments/mspss12_en/draft/1.0.0-student-en.json'
import reviewTranslation from '../../modules/scale/instruments/mspss12_en/draft/1.0.0-student.json'
import scoring from '../../modules/scale/instruments/mspss12_en/draft/scoring.json'

test('MSPSS draft compiles a descriptive report and scores its fixed item positions', () => {
  const catalog = parseScaleInstrumentSourceSchema(source)
  const { instrumentKey: toolKey, instrumentVersion } = catalog.identity
  assert.equal(catalog.candidatePreview?.status, 'CATALOG_ONLY')
  assert.equal(catalog.executable, undefined)
  assert.equal(releaseManifest.toolKey, toolKey)
  assert.deepEqual(releaseManifest.releases, [])
  assert.equal(parameters.toolKey, toolKey)
  assert.equal(report.toolKey, toolKey)
  assert.equal(parameters.contentVersion, instrumentVersion)
  assert.equal(report.contentVersion, instrumentVersion)
  assert.equal(report.parameterVersion, parameters.version)
  assert.equal(parameters.scoringVersion, scoring.scoringVersion)
  assert.equal(report.report.reportVersion, report.version)

  const reportDefinition = scaleReportDefinitionSchema.parse(report.report)
  const visibility = scaleReportVisibilitySchema.parse(report.reportVisibility)
  assert.equal(visibility.audiences.subject?.numericScores, true)
  assert.equal(visibility.audiences.teacher?.numericScores, false)
  assert.equal(visibility.audiences.researcher?.individualInterpretations, false)

  const parameterPayload = parameterPayloadSchema.parse({
    referencePolicy: parameters.referencePolicy,
    references: parameters.references,
  })
  assert.equal(parameterPayload.referencePolicy.type, 'none')
  assert.deepEqual(parameterPayload.references, [])

  // This fixture verifies positions and the renderer without copying question,
  // instruction or option text from the author's instrument.
  const responseSetKey = 'synthetic-rating-1-7'
  const definition = scaleDefinitionSchema.parse({
    schemaVersion: 2,
    versionAxes: { schemaVersion: 1, subjectKey: 'mspss12', locale: 'en', localizationVersion: '1.0.0' },
    respondentType: 'participant_self_report',
    source: { title: 'Synthetic scoring fixture' },
    license: { status: 'self_authored', redistribution: 'allowed' },
    display: { randomizeItems: false },
    responseSets: [{
      key: responseSetKey,
      options: Array.from({ length: 7 }, (_, index) => ({
        value: String(index + 1), label: String(index + 1), score: index + 1,
      })),
    }],
    items: scoring.itemRules.map(({ itemCode }, index) => ({
      itemCode, content: 'Synthetic test position ' + (index + 1),
      type: 'single', required: true, sortOrder: index, responseSetKey,
    })),
    scoring,
    report: reportDefinition,
    referencePolicy: parameterPayload.referencePolicy,
  })
  assert.deepEqual(validateAudienceReport(definition), [])
  const internalChineseCopy = scaleReportDefinitionSchema.parse(reviewTranslation.report)
  const issues = validateAudienceReport({ ...definition, report: internalChineseCopy })
  assert.ok(issues.some(issue => issue.message === 'AUDIENCE_LANGUAGE_QC_REQUIRED'))
  const validation = validateScaleDefinition(definition, { instrumentClass: 'STANDARD', forPublish: false })
  assert.deepEqual(validation.issues.filter(issue => issue.severity === 'error'), [])

  const compiled = compileStandardCombinationReport('MSPSS-12 draft trial', definition, true, [])
  assert.deepEqual(compiled.blockers, [])
  assert.ok(compiled.template)
  const reference = toolReference('SCALE', toolKey, { synthetic: true })
  function part(axis: Axis, version: string, payload: unknown): Part {
    return { axis, version, sourceVersion: instrumentVersion, hash: canonicalHash(payload), payload, reference }
  }
  const triplet: Triplet = {
    schemaVersion: 1, toolKey, instrumentVersion, title: 'MSPSS-12 draft trial',
    parts: {
      CONTENT: part('CONTENT', instrumentVersion, definition),
      PARAMETERS: part('PARAMETERS', parameters.version, parameterPayload),
      REPORT: part('REPORT', report.version, reportDefinition),
    },
    definition, references: [], template: compiled.template, combinationHash: canonicalHash(definition), blockers: [], reference,
  }
  assertDeclaredScaleArtwork(triplet, resolve(__dirname, '../../../../..'))

  const examples = computeDeclaredStandardTrial(triplet)
  assert.deepEqual(examples.map(example => example.scores.scores.map(score => score.value)), [
    [1, 1, 1, 1], [4, 4, 4, 4], [7, 7, 7, 7],
  ])
  assert.ok(examples.every(example => example.report?.blocks.length))

  const pattern = [5, 5, 2, 2, 5, 7, 7, 2, 7, 5, 2, 7]
  const answers = definition.items.map((item, index) => ({ itemCode: item.itemCode, responseValue: String(pattern[index]) }))
  const mixed = scoreScale(definition, answers)
  assert.deepEqual(mixed.scores.map(({ key, value }) => [key, value]), [
    ['support_total', 56 / 12], ['family_support', 2],
    ['friends_support', 7], ['significant_other_support', 5],
  ])
  assert.equal(mixed.quality.status, 'interpretable')

  const incomplete = scoreScale(definition, answers.filter(answer => answer.itemCode !== 'MSPSS_03'))
  assert.deepEqual(incomplete.scores.map(score => score.value), [null, null, 7, 5])
  assert.equal(incomplete.quality.status, 'invalid')
  assert.ok(incomplete.quality.flags.includes('missing_items'))
})
