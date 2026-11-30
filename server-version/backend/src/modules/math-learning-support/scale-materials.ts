import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../assessment-runtime/canonical'
import { compileScaleRuntime } from '../assessment-runtime/compiler'
import {
  hashScaleDefinition, MATH_SUPPORT_DIMENSION_MEAN_VERSION, validateScaleDefinition, type ScaleDefinitionV2,
} from '../scale/scale-definition'
import { scoreScale } from '../scale/scale-scoring'
import { bandSchema, getMathSupportTool, type MathSupportBand } from './catalog'
import type { MathScaleDimension, MathSupportFrozenScale, MissingOption } from './scale-responses'
import adapters from './materials/adapters.json'
import adultSource from './materials/adult_scales.json'
import studentSource from './materials/student_scales.json'

const zeroToThree = z.number().int().min(0).max(3)
const options = z.array(z.object({ value: zeroToThree, label: z.string().min(1) })).length(4)
  .refine(values => values.every((value, index) => value.value === index))
const studentMissingOption = z.object({ value: z.null(), reason: z.string(), label: z.string().min(1) })
const adultMissingOption = z.object({ code: z.string(), label: z.string().min(1) })
const studentSets = z.record(z.string(), z.object({ options, missing_options: z.array(studentMissingOption) })).parse(studentSource.response_sets)
const adultSets = z.record(z.string(), z.object({ options, missing_options: z.array(adultMissingOption) })).parse(adultSource.response_sets)
const item = z.object({ item_id: z.string(), position: z.number().int().positive(), dimension_id: z.string(), text: z.string().min(1) })
const dimension = z.object({
  dimension_id: z.string(), report_dimension_id: z.string(), label: z.string(), minimum_answered: z.number().int().positive(),
  direction: z.literal('higher_is_more'),
})
const studentRange = z.enum(['less_endorsement', 'middle_response_range', 'more_endorsement', 'insufficient'])
const adultRange = z.enum(['LOW_REPORTED_FREQUENCY', 'MIDDLE_REPORTED_FREQUENCY', 'HIGH_REPORTED_FREQUENCY', 'UNAVAILABLE'])
const studentInstruments = z.array(z.object({
  tool_key: z.string(), content_version: z.string(), scoring_version: z.string(), report_version: z.string(),
  name: z.string(), band: bandSchema, instructions: z.string(),
  items: z.array(item.extend({
    transform: z.literal('identity'), response_set_id: z.string(), additional_missing_options: z.array(studentMissingOption),
  })),
  dimensions: z.array(dimension.extend({ items: z.array(z.string()), feedback: z.object({
    less_endorsement: z.string(), middle_response_range: z.string(), more_endorsement: z.string(), insufficient: z.string(),
  }) })),
})).length(12).parse(studentSource.instruments)
const adultInstruments = z.array(z.object({
  instrument_id: z.string(), version: z.string(), name: z.string(), band: bandSchema, instruction: z.string(),
  respondent_type: z.enum(['PARENT', 'TEACHER']),
  items: z.array(item.extend({ reverse: z.literal(false), response_set: z.string() })),
  dimensions: z.array(dimension.extend({
    item_ids: z.array(z.string()),
    feedback: z.object({ branches: z.array(z.object({ branch_id: adultRange, text: z.string() })).length(4) }),
  })),
})).length(24).parse(adultSource.instruments)
const studentBankHash = canonicalHash(studentSource)
const adultBankHash = canonicalHash(adultSource)
const studentMissing = z.enum(Object.keys(adapters.missingMappings.student))
const adultMissing = z.enum(Object.keys(adapters.missingMappings.adult))

type MathScaleItem = { id: string; position: number; dimension: string; text: string; setKey: string; missing: MissingOption[] }
type SourceType = 'student' | 'adult'
type SourceScale = {
  sourceType: SourceType; key: string; title: string; instruction: string; bankHash: string; band: MathSupportBand;
  contentVersion: string; scoringVersion: string; reportVersion: string; respondentType: string;
  items: MathScaleItem[]; dimensions: MathScaleDimension[];
}

const bank = new Map<string, SourceScale>()
for (const source of studentInstruments) {
  bank.set(source.tool_key, {
    sourceType: 'student', key: source.tool_key, title: source.name, instruction: source.instructions, bankHash: studentBankHash,
    band: source.band, contentVersion: source.content_version, scoringVersion: source.scoring_version,
    reportVersion: source.report_version, respondentType: 'student_self_report',
    items: source.items.map(row => ({
      id: row.item_id, position: row.position, dimension: row.dimension_id, text: row.text, setKey: row.response_set_id,
      missing: [...studentSets[row.response_set_id].missing_options, ...row.additional_missing_options]
        .map(({ reason, label }) => ({ reason: studentMissing.parse(reason), label })),
    })),
    dimensions: source.dimensions.map(row => ({
      id: row.dimension_id, reportId: row.report_dimension_id, label: row.label, minimum: row.minimum_answered,
      items: row.items, feedback: studentRange.options.map(key => row.feedback[key]),
    })),
  })
}
for (const source of adultInstruments) {
  bank.set(source.instrument_id, {
    sourceType: 'adult', key: source.instrument_id, title: source.name, instruction: source.instruction, bankHash: adultBankHash,
    band: source.band, contentVersion: source.version, scoringVersion: source.version, reportVersion: source.version,
    respondentType: source.respondent_type === 'PARENT' ? 'parent_report' : 'teacher_report',
    items: source.items.map(row => ({
      id: row.item_id, position: row.position, dimension: row.dimension_id, text: row.text, setKey: row.response_set,
      missing: adultSets[row.response_set].missing_options.map(({ code, label }) => ({ reason: adultMissing.parse(code), label })),
    })),
    dimensions: source.dimensions.map(row => ({
      id: row.dimension_id, reportId: row.report_dimension_id, label: row.label, minimum: row.minimum_answered,
      items: row.item_ids, feedback: adultRange.options.map(key => row.feedback.branches.find(branch => branch.branch_id === key)!.text),
    })),
  })
}

function buildDraft(source: SourceScale) {
  const tool = getMathSupportTool(source.key)
  const sorted = [...source.items].sort((a, b) => a.position - b.position)
  const sets = source.sourceType === 'student' ? studentSets : adultSets
  const itemIndex = new Map(sorted.map(row => [row.id, row]))
  const dimensionItems = source.dimensions.flatMap(entry => entry.items)
  if (tool.origin !== 'NEW' || tool.kind !== 'SCALE' || tool.band !== source.band
    || tool.contentVersion !== source.contentVersion || tool.scoringVersion !== source.scoringVersion
    || tool.reportVersion !== source.reportVersion || tool.itemCount !== sorted.length
    || itemIndex.size !== sorted.length || sorted.some((row, i) => row.position !== i + 1)
    || new Set(dimensionItems).size !== itemIndex.size || dimensionItems.length !== itemIndex.size
    || source.dimensions.some(entry => entry.minimum !== Math.ceil(entry.items.length * 0.75)
      || entry.items.some(id => itemIndex.get(id)?.dimension !== entry.id))) {
    throw new Error('MATH_SUPPORT_SCALE_SOURCE_MISMATCH:' + source.key)
  }

  const definition: ScaleDefinitionV2 = {
    schemaVersion: 2,
    versionAxes: { schemaVersion: 1, subjectKey: source.key, locale: 'zh-CN', localizationVersion: source.contentVersion },
    source: { title: source.title, citation: '数学学习支持场景工具包 v1.0.0' },
    license: { status: 'self_authored', redistribution: 'allowed' },
    respondentType: source.respondentType,
    display: { randomizeItems: false },
    responseSets: Array.from(new Set(sorted.map(row => row.setKey)), key => ({
      key, options: sets[key].options.map(option => ({ ...option, score: option.value })),
    })),
    items: sorted.map(row => ({
      itemCode: row.id, content: row.text, sortOrder: row.position - 1, responseSetKey: row.setKey,
      type: 'single', required: false, randomizeOptions: false,
    })),
    scoring: {
      scoringVersion: MATH_SUPPORT_DIMENSION_MEAN_VERSION,
      itemRules: sorted.map(row => ({ itemCode: row.id, transform: { type: 'identity' } })),
      defaultMissingPolicy: { type: 'mean_of_available_if_min_answered', minimumAnswered: 3 },
      scores: source.dimensions.map(entry => ({
        key: entry.id, type: 'dimension', label: entry.label, direction: 'higher_is_more', canonical: false, displayPrecision: 2,
        missingPolicy: { type: 'mean_of_available_if_min_answered', minimumAnswered: entry.minimum },
        source: { type: 'items', aggregation: 'mean', items: entry.items.map(itemCode => ({ itemCode, weight: 1 })) },
      })),
    },
    report: {
      reportVersion: source.reportVersion,
      primaryScoreKeys: source.dimensions.map(entry => entry.id),
      scoreOrder: source.dimensions.map(entry => entry.id),
      interpretations: source.dimensions.map(entry => ({
        scoreKey: entry.id, headline: entry.label, summary: '过去两周相关情境的自述或观察。',
        source: { type: 'score_only' }, bands: [], guidance: [],
      })),
      limitations: ['均值仅描述本次题目与回答。仅用于教育支持试测，不用于常模比较、诊断或评价成人。'],
      disclaimer: '本报告保留各维度和各报告来源的独立结果。',
    },
    referencePolicy: { type: 'none' },
  }
  const checked = validateScaleDefinition(definition)
  if (!checked.definition || checked.issues.some(issue => issue.severity === 'error')) {
    throw new Error('MATH_SUPPORT_SCALE_DEFINITION_INVALID:' + source.key + ':' + JSON.stringify(checked.issues))
  }
  const definitionHash = hashScaleDefinition(checked.definition)
  const runtime = compileScaleRuntime({ instrumentKey: source.key, instrumentVersion: source.contentVersion,
    sourceDefinitionHash: definitionHash, definition: checked.definition })
  const identity = {
    toolKey: source.key, band: source.band, locale: 'zh-CN', contentVersion: source.contentVersion,
    scoringVersion: source.scoringVersion, reportVersion: source.reportVersion, parameterVersion: null,
    materialHash: canonicalHash({ source: source.bankHash, key: source.key }),
    definitionHash, compiledRuntimeHash: runtime.compiledRuntimeHash,
  }
  return retainImmutableCanonicalValue({ identity, sourceType: source.sourceType, title: source.title,
    instruction: source.instruction, items: sorted, dimensions: source.dimensions, definition: checked.definition, runtime,
  })
}

type DraftScale = ReturnType<typeof buildDraft>
const drafts = new Map<string, DraftScale>()

/** The source S version and the engine's compatible algorithm ID are intentionally distinct axes. */
export function getMathSupportScaleDraft(key: string, band: MathSupportBand) {
  const source = bank.get(key)
  if (!source || source.band !== band) throw new Error('MATH_SUPPORT_SCALE_SCOPE_MISMATCH')
  const existing = drafts.get(key)
  if (existing) return existing
  const draft = buildDraft(source)
  drafts.set(key, draft)
  return draft
}

const answerSchema = z.object({
  itemId: z.string(), value: z.union([z.string(), zeroToThree, z.null()]), presented: z.boolean(),
  missingReason: z.string().optional(), contentHelp: z.boolean().optional(),
  answeredAt: z.iso.datetime().nullable().optional(),
}).strict()
export type MathSupportScaleAnswer = z.input<typeof answerSchema>

function normalizeAnswer(scope: SourceType, item: MathScaleItem, input?: MathSupportScaleAnswer) {
  const row = input ? answerSchema.parse(input) : null
  const presented = row?.presented ?? false
  const transport = row?.value ?? null
  const value = scope === 'student' && typeof transport === 'string' && /^[0-3]$/.test(transport) ? Number(transport) : transport
  const rawValue = value === null ? null : zeroToThree.parse(value)
  const contentHelp = row?.contentHelp ?? false
  if (rawValue !== null && (!presented || row?.missingReason) || contentHelp && (scope !== 'student' || !presented)) {
    throw new Error('MATH_SUPPORT_SCALE_ANSWER_INVALID')
  }
  const sourceMissingReason = scope === 'student'
    ? contentHelp ? 'content_help' : rawValue === null ? studentMissing.parse(row?.missingReason ?? (presented ? 'skipped' : 'not_reached')) : null
    : rawValue === null ? adultMissing.parse(row?.missingReason ?? 'UNANSWERED') : null
  const explicitOption = row?.missingReason
  const serverReason = scope === 'student' ? ['skipped', 'not_reached', 'technical_interruption', 'content_help'] : ['UNANSWERED', 'INTERRUPTED']
  if (explicitOption && !serverReason.includes(explicitOption)
    && (!presented || !item.missing.some(entry => entry.reason === explicitOption))) throw new Error('MATH_SUPPORT_SCALE_ANSWER_INVALID')
  if (row?.answeredAt && !presented || explicitOption === 'not_reached' && presented || explicitOption === 'content_help' && !contentHelp)
    throw new Error('MATH_SUPPORT_SCALE_ANSWER_INVALID')
  const mapping: Record<string, string> = adapters.missingMappings[scope]
  return {
    itemId: item.id, rawValue, ...(typeof transport === 'string' ? { rawTransportValue: transport } : {}),
    scoringValue: contentHelp ? null : rawValue, presented, contentHelp, answeredAt: row?.answeredAt ?? null,
    sourceMissingReason, missingReason: sourceMissingReason ? mapping[sourceMissingReason] : null,
  }
}

/** Report facts hold exact values and native reasons. The role's access ceiling is applied before projection. */
export function scoreMathSupportScale(draft: DraftScale, input: readonly MathSupportScaleAnswer[]) {
  const byId = new Map(input.map(row => [row.itemId, row]))
  const known = new Set(draft.items.map(entry => entry.id))
  if (byId.size !== input.length || input.some(row => !known.has(row.itemId))) throw new Error('MATH_SUPPORT_SCALE_ANSWER_INVALID')
  const rows = draft.items.map(row => normalizeAnswer(draft.sourceType, row, byId.get(row.id)))
  const valid = rows.flatMap(row => row.scoringValue === null ? [] : [{ itemCode: row.itemId, responseValue: row.scoringValue }])
  const result = scoreScale(draft.definition, valid)
  const dimensions = result.scores.map(score => {
    const source = draft.dimensions.find(row => row.id === score.key)!
    const value = score.value
    const planned = source.items.length
    const answered = score.answeredItems.length
    const quality = value === null ? 'unavailable' : answered === planned ? 'complete' : 'limited'
    const branch = value === null ? 3 : value < 1 ? 0 : value < 2 ? 1 : 2
    const sourceQuality = draft.sourceType === 'student' ? value === null ? 'insufficient' : quality
      : value === null ? 'UNAVAILABLE' : quality === 'complete' ? 'AVAILABLE' : 'AVAILABLE_WITH_MISSING'
    const ranges = draft.sourceType === 'student' ? studentRange : adultRange
    return {
      key: source.reportId, label: source.label, value, valid: answered, planned, minimum: source.minimum,
      quality, sourceQuality, unit: '0–3', responseBand: value === null ? null : ranges.options[branch],
      feedback: source.feedback[branch],
    }
  })
  return { identity: draft.identity, quality: !valid.length ? 'invalid' : valid.length === rows.length ? 'complete' : 'limited',
    rows, dimensions,
  }
}

export function mathSupportFrozenScale(draft: DraftScale): MathSupportFrozenScale {
  return { sourceType: draft.sourceType, missing: Object.fromEntries(draft.items.map(item => [item.id, item.missing])),
    dimensions: draft.dimensions }
}
