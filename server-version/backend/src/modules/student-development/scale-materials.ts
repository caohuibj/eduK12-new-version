import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../assessment-runtime/canonical'
import { compileScaleRuntime } from '../assessment-runtime/compiler'
import { hashScaleDefinition, INDEPENDENT_DIMENSION_MEAN_VERSION, validateScaleDefinition, type ScaleDefinitionV2 } from '../scale/scale-definition'
import { prepareRelease } from '../measurement-content/release'
import { scaleMeasurementRelease } from '../measurement-content/scale'
import { scoreScale } from '../scale/scale-scoring'
import { selectStudentDevelopmentPlan, StudentDevelopmentError, type StudentDevelopmentSelection } from './plans'
import source from './materials/original_scales.json'
import feedbackSource from './materials/feedback.json'

const sourceScale = z.object({
  toolKey: z.string(), title: z.string(), informant: z.enum(['student', 'parent', 'teacher']),
  window: z.string(), scope: z.literal('G46-G1012'), note: z.string(), maturity: z.literal('PILOT'),
  anchors: z.array(z.object({ value: z.number().int().min(1).max(5), label: z.string() }).strict()).length(5),
  skip: z.object({ value: z.null(), label: z.string() }).strict(),
  items: z.array(z.object({ id: z.string(), dimension: z.string(), text: z.string(), reverse: z.boolean() }).strict()),
  score: z.object({
    method: z.literal('mean'), minAnsweredFraction: z.literal(0.75), reverseFormula: z.literal(6), reportUnit: z.literal('1-5'),
    missing: z.literal('null'), noTotal: z.literal(true),
  }).strict(),
}).strict()

const feedback = z.object({
  label: z.string(), description: z.string(), action: z.string(), highAnchor: z.string(), lowAnchor: z.string(),
  middleAnchor: z.string(), unavailable: z.string(), noClinicalOrRanking: z.literal(true),
}).strict()

const scaleBank = z.array(sourceScale).length(12).parse(source.scales)
const texts = z.record(z.string(), z.record(z.string(), feedback)).parse(feedbackSource.scales)
const version = '1.0.0'
const parameterVersion = '1.0.0'
const scopeRole = { student: 'STUDENT_SELF', parent: 'PARENT_REPORT', teacher: 'TEACHER_REPORT' } as const

function defineDraft(material: z.infer<typeof sourceScale>) {
  const dimensions = Object.keys(texts[material.toolKey])
  const items = material.items.map((item, sortOrder) => ({
    itemCode: item.id, content: item.text, type: 'single', required: false, sortOrder, responseSetKey: 'response',
    randomizeOptions: false,
  }))
  const definition: ScaleDefinitionV2 = {
    schemaVersion: 2,
    versionAxes: { schemaVersion: 1, subjectKey: material.toolKey, locale: 'zh-CN', localizationVersion: version },
    respondentType: { student: 'student_self_report', parent: 'parent_report', teacher: 'teacher_report' }[material.informant],
    source: { title: material.title, citation: 'eduK12 学生发展三场景开发规格包 v1.0.0' },
    license: { status: 'self_authored', redistribution: 'allowed' },
    display: { randomizeItems: false },
    responseSets: [{ key: 'response', options: material.anchors.map(anchor => ({ ...anchor, score: anchor.value })) }],
    items,
    scoring: {
      scoringVersion: INDEPENDENT_DIMENSION_MEAN_VERSION,
      itemRules: material.items.map(item => ({
        itemCode: item.id, transform: { type: item.reverse ? 'reverse' : 'identity' },
      })),
      defaultMissingPolicy: { type: 'mean_of_available_if_min_answered', minimumAnswered: 3 },
      scores: dimensions.map(dimension => ({
        key: dimension, type: 'dimension', label: texts[material.toolKey][dimension].label,
        direction: 'descriptive', canonical: false, displayPrecision: 1,
        source: {
          type: 'items', aggregation: 'mean',
          items: material.items.filter(item => item.dimension === dimension).map(item => ({ itemCode: item.id, weight: 1 })),
        },
      })),
    },
    report: {
      reportVersion: version,
      primaryScoreKeys: dimensions,
      scoreOrder: dimensions,
      interpretations: dimensions.map(dimension => {
        const content = texts[material.toolKey][dimension]
        return { scoreKey: dimension, headline: content.label, summary: content.description,
          source: { type: 'score_only' }, bands: [], guidance: [] }
      }),
      limitations: [material.note],
      disclaimer: feedbackSource.globalDisclaimer,
    },
    referencePolicy: { type: 'none' },
  }
  const checked = validateScaleDefinition(definition)
  if (!checked.definition || checked.issues.some(issue => issue.severity === 'error')) {
    throw new Error(`STUDENT_SCALE_INVALID:${material.toolKey}:${JSON.stringify(checked.issues)}`)
  }
  const measurement = prepareRelease(scaleMeasurementRelease({
    localId: material.toolKey, version, instrumentVersion: version, definition: checked.definition,
    instrumentClass: 'STANDARD', scope: { kind: 'PLATFORM' },
    provenance: { declaredMaturity: 'PILOT', publication: 'HOLD', source: 'student-assessment-devkit-1.0.0' },
  }))
  const contentHash = measurement.contentHash
  const runtime = compileScaleRuntime({
    instrumentKey: material.toolKey, instrumentVersion: version, definition: checked.definition,
    sourceDefinitionHash: hashScaleDefinition(checked.definition),
  })
  const parameter = { version: parameterVersion, contentHash, referencePolicy: checked.definition.referencePolicy,
    scoringVersion: checked.definition.scoring.scoringVersion }
  const report = {
    version, contentHash, parameterHash: canonicalHash(parameter), audience: scopeRole[material.informant],
    window: material.window, skip: material.skip,
    labels: texts[material.toolKey], anchors: feedbackSource.cutpointsAreResponseAnchorsOnly,
    definition: checked.definition.report,
  }
  const identity = { family: 'SCALE' as const, toolKey: material.toolKey, contentVersion: version,
    parameterVersion, reportVersion: version, digest: canonicalHash({ contentHash, parameter, report }) }
  return retainImmutableCanonicalValue({
    title: material.title, state: 'DRAFT_PILOT' as const, releaseState: 'HOLD' as const, informant: material.informant,
    content: checked.definition, identity, parameter, report, runtime, measurement,
  })
}

const drafts = new Map(scaleBank.map(material => [material.toolKey, defineDraft(material)]))
export function studentDevelopmentScaleDraft(toolKey: string, scope: StudentDevelopmentSelection) {
  const draft = drafts.get(toolKey)
  const { slots } = selectStudentDevelopmentPlan(scope)
  if (!draft || draft.informant !== scope.role || !slots.some(slot => slot.family === 'SCALE' && slot.logicalTool === toolKey))
    throw new StudentDevelopmentError('REFERENCE_MISMATCH')
  return draft
}

export function scoreStudentDevelopmentScale(
  frozen: ReturnType<typeof studentDevelopmentScaleDraft>, answers: Record<string, number | null>,
) {
  const responses = Object.entries(answers).flatMap(([itemCode, responseValue]) =>
    responseValue === null ? [] : [{ itemCode, responseValue }])
  const known = new Set(frozen.content.items.map(item => item.itemCode))
  if (Object.keys(answers).some(key => !known.has(key))) throw new StudentDevelopmentError('REFERENCE_MISMATCH')
  const result = scoreScale(frozen.content, responses)
  const adjusted = new Map(result.itemScores.map(item => [item.itemCode, item.score]))
  const { anchors, labels } = frozen.report
  return {
    quality: result.quality,
    version: frozen.identity,
    dimensions: result.scores.map(score => {
      const content = labels[score.key]
      const value = score.value
      return {
        scoreKey: score.key, value, answered: score.answeredItems.length, planned: score.expectedItems.length,
        numerator: score.answeredItems.length ? score.answeredItems.reduce((sum, item) => sum + adjusted.get(item)!, 0) : null,
        unit: '1-5', prorated: score.prorated,
        feedback: value === null ? content.unavailable : value <= anchors.lowMax ? content.lowAnchor :
          value >= anchors.highMin ? content.highAnchor : content.middleAnchor,
        action: value === null ? null : content.action,
      }
    }),
  }
}
