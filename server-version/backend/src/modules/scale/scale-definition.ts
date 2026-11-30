import {materialListSchema,publicMaterial} from '../assessment-media/material'
import { reportArtworkKeySchema, reportIllustrationKeySchema } from '../measurement-content/report-artwork'
import { hasImmutableCanonicalValue } from '../assessment-runtime/canonical'
import { rawScoreFeedbackSchema, rawScoreFeedbackBindingIssues } from './raw-score-feedback'
import { validateAudienceReport } from './library/audience-report-gate'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { assessmentImagePresentationListSchema } from '../assessment-media/assessment-image-presentation'
import { assessmentVideoPresentationSchema } from '../assessment-media/assessment-video'

export type ScaleResponseValue = string | number

export const scaleDirectionSchema = z.enum([
  'higher_is_better',
  'higher_is_worse',
  'higher_is_more',
  'lower_is_better',
  'bipolar',
  'descriptive',
])
export type ScaleDirection = z.infer<typeof scaleDirectionSchema>

export const scaleAggregationSchema = z.enum(['sum', 'mean', 'weighted_sum', 'weighted_mean'])
export type ScaleAggregation = z.infer<typeof scaleAggregationSchema>

export const scaleMissingPolicySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('complete_required') }),
  z.object({ type: z.literal('allow_missing_without_proration') }),
  z.object({ type: z.literal('prorate_if_min_answered'), minimumAnswered: z.number().int().positive() }),
  z.object({ type: z.literal('mean_of_available_if_min_answered'), minimumAnswered: z.number().int().positive() }),
  z.object({ type: z.literal('source_defined') }),
])
export type ScaleMissingPolicy = z.infer<typeof scaleMissingPolicySchema>

const responseValueSchema = z.union([z.string(), z.number().finite()])

export const scaleResponseOptionSchema = z.object({
  value: responseValueSchema,
  label: z.string().min(1),
  score: z.number().finite(),
})
export type ScaleResponseOption = z.infer<typeof scaleResponseOptionSchema>

export const scaleResponseSetSchema = z.object({
  key: z.string().min(1),
  options: z.array(scaleResponseOptionSchema).min(2),
})
export type ScaleResponseSet = z.infer<typeof scaleResponseSetSchema>

const transformSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('identity') }),
  z.object({ type: z.literal('reverse') }),
  z.object({ type: z.literal('map'), values: z.record(z.string(), z.number().finite()) }),
])
export type ScaleTransform = z.infer<typeof transformSchema>

export const scaleItemPurposeSchema = z.enum(['CONTENT', 'UNSCORED', 'ATTENTION_CHECK', 'SOCIAL_DESIRABILITY'])
export const isScaleContentItem = (item: { purpose?: string }): boolean => !item.purpose || item.purpose === 'CONTENT'
export const isScaleQualityItem = (item: { purpose?: string }): boolean => item.purpose === 'ATTENTION_CHECK' || item.purpose === 'SOCIAL_DESIRABILITY'

export const scaleItemDefinitionSchema = z.object({
  purpose: scaleItemPurposeSchema.optional(),
  attentionTarget: responseValueSchema.optional(),
  itemCode: z.string().min(1),
  content: z.string().min(1),
  materials:materialListSchema.optional(),
  images: assessmentImagePresentationListSchema.optional(),
  video: assessmentVideoPresentationSchema.optional(),
  type: z.string().default('single'),
  required: z.boolean().default(true),
  sortOrder: z.number().int().nonnegative(),
  responseSetKey: z.string().min(1),
  randomizeOptions: z.boolean().default(false),
})
export type ScaleItemDefinition = z.infer<typeof scaleItemDefinitionSchema>

export const scaleItemRuleSchema = z.object({
  itemCode: z.string().min(1),
  transform: transformSchema.default({ type: 'identity' }),
})
export type ScaleItemRule = z.infer<typeof scaleItemRuleSchema>

const itemSourceSchema = z.object({
  type: z.literal('items'),
  items: z.array(z.object({ itemCode: z.string().min(1), weight: z.number().finite().positive().default(1) })).min(1),
  aggregation: scaleAggregationSchema,
})

const scoreSourceSchema = z.object({
  type: z.literal('scores'),
  scores: z.array(z.object({ scoreKey: z.string().min(1), weight: z.number().finite().positive().default(1) })).min(1),
  aggregation: scaleAggregationSchema,
})

const declaredScoreRangeSchema = z.object({
  min: z.number().finite(),
  max: z.number().finite(),
}).refine((range) => range.min <= range.max, {
  message: 'score range 的 min 不能大于 max',
})

export const scaleScoreDefinitionSchema = z.object({
  key: z.string().min(1),
  type: z.enum(['total', 'dimension']),
  label: z.string().min(1),
  description: z.string().optional(),
  direction: scaleDirectionSchema,
  canonical: z.boolean().default(false),
  displayPrecision: z.number().int().min(0).max(6).default(1),
  // Generic scorers derive this range from response mappings. A custom scorer
  // must declare it so the report can still show the instrument's real scale.
  range: declaredScoreRangeSchema.optional(),
  missingPolicy: scaleMissingPolicySchema.optional(),
  source: z.union([itemSourceSchema, scoreSourceSchema]),
})
export type ScaleScoreDefinition = z.infer<typeof scaleScoreDefinitionSchema>

const guidanceSchema = z.object({
  category: z.enum(['reflection', 'strategy', 'environment', 'support']),
  text: z.string().min(1),
})

const interpretationSchema = z.object({
  scoreLabel: z.string().trim().min(1).max(160).optional(),
  provisional: z.literal(true).optional(),
  scoreKey: z.string().min(1),
  headline: z.string().min(1),
  source: z.discriminatedUnion('type', [
    z.object({ type: z.literal('score_only') }),
    z.object({ type: z.literal('reference_context') }),
    z.object({ type: z.literal('shared_theoretical_range') }),
    z.object({ type: z.literal('reference'), referenceVersion: z.string().min(1), referenceKind: z.enum(['normative_distribution', 'criterion_threshold', 'descriptive_sample', 'theoretical_range']) }),
  ]).default({ type: 'score_only' }),
  summary: z.string().min(1),
  bands: z.array(z.object({
    key: z.string().min(1),
    label: z.string().min(1),
    summary: z.string().min(1),
    guidance: z.array(guidanceSchema).default([]),
  })).default([]),
  guidance: z.array(guidanceSchema).default([]),
})
export type ScaleInterpretationDefinition = z.infer<typeof interpretationSchema>

export const scaleReportDefinitionSchema = z.object({
  artworkKey: reportArtworkKeySchema.optional(),
  illustrationKey: reportIllustrationKeySchema.optional(),
  rawScoreFeedback: rawScoreFeedbackSchema.optional(),
  audienceContract: z.object({ schemaVersion: z.literal(1), respondent: z.enum(['STUDENT_SELF','ADULT_SELF','PARENT_REPORT','TEACHER_REPORT','OBSERVER_REPORT']), audience: z.enum(['student','parent','teacher']), locale: z.string().min(1), longitudinalMetricKeys: z.array(z.string().min(1)).max(100).optional(), qcReview: z.object({ reviewer: z.string().min(1), reviewedAt: z.string().datetime(), basis: z.string().min(1) }).strict().optional() }).strict().optional(),
  reportVersion: z.string().min(1),
  primaryScoreKeys: z.array(z.string().min(1)).min(1),
  scoreOrder: z.array(z.string().min(1)).min(1),
  interpretations: z.array(interpretationSchema).default([]),
  limitations: z.array(z.string().min(1)).default([]),
  disclaimer: z.string().min(1),
})
export type ScaleReportDefinition = z.infer<typeof scaleReportDefinitionSchema>

export const scaleReferencePolicySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }),
  z.object({
    type: z.literal('declared'),
    selections: z.array(z.object({
      scoreKey: z.string().min(1),
      referenceVersion: z.string().min(1),
      referenceKind: z.enum(['normative_distribution', 'criterion_threshold', 'descriptive_sample', 'theoretical_range']),
    })).default([]),
  }),
])
export type ScaleReferencePolicy = z.infer<typeof scaleReferencePolicySchema>

export const scaleDefinitionSchema = z.object({
  schemaVersion: z.literal(2),
  versionAxes: z.object({ schemaVersion: z.literal(1), subjectKey: z.string().min(1), locale: z.string().min(1), localizationVersion: z.string().min(1) }).strict().optional(),
  respondentType: z.string().min(1),
  source: z.object({
    title: z.string().optional(),
    citation: z.string().optional(),
    url: z.string().url().optional(),
    publicationYear: z.number().int().min(1800).max(2200).optional(),
  }),
  license: z.object({
    status: z.enum(['verified', 'authorized', 'self_authored', 'unknown']),
    redistribution: z.enum(['allowed', 'restricted', 'unknown']),
    note: z.string().optional(),
  }),
  display: z.object({
    randomizeItems: z.boolean().default(false),
  }),
  responseSets: z.array(scaleResponseSetSchema).min(1),
  items: z.array(scaleItemDefinitionSchema).min(1),
  scoring: z.object({
    scoringVersion: z.string().min(1),
    itemRules: z.array(scaleItemRuleSchema).min(1),
    defaultMissingPolicy: scaleMissingPolicySchema,
    scores: z.array(scaleScoreDefinitionSchema).min(1),
    scorerKey: z.string().optional(),
  }),
  report: scaleReportDefinitionSchema,
  referencePolicy: scaleReferencePolicySchema,
})
export type ScaleDefinitionV2 = z.infer<typeof scaleDefinitionSchema>

export const INDEPENDENT_DIMENSION_MEAN_VERSION = 'student-development-mean-v1'
export const MATH_SUPPORT_DIMENSION_MEAN_VERSION = 'math-support-available-mean-v1'

const independentDimensionVersion = (scoringVersion: string) =>
  scoringVersion === INDEPENDENT_DIMENSION_MEAN_VERSION || scoringVersion === MATH_SUPPORT_DIMENSION_MEAN_VERSION

export const usesIndependentAvailableMeans = (definition: ScaleDefinitionV2): boolean =>
  independentDimensionVersion(definition.scoring.scoringVersion)
  && definition.scoring.scores.length > 0 && definition.scoring.scores.every(score =>
    score.type === 'dimension' && !score.canonical
    && (score.missingPolicy ?? definition.scoring.defaultMissingPolicy).type === 'mean_of_available_if_min_answered',
  )

export function scaleQualityForScores(scoringVersion: string, scores: readonly { canonical: boolean; status: string; answeredItems?: readonly string[] }[]) {
  if (scoringVersion === MATH_SUPPORT_DIMENSION_MEAN_VERSION) {
    if (scores.every(score => !score.answeredItems?.length)) return 'invalid'
    return scores.some(score => score.status !== 'calculated') ? 'limited' : 'interpretable'
  }
  if (scoringVersion === INDEPENDENT_DIMENSION_MEAN_VERSION) {
    if (scores.every(score => score.status === 'not_calculable')) return 'invalid'
    return scores.some(score => score.status !== 'calculated') ? 'limited' : 'interpretable'
  }
  const canonical = scores.filter(score => score.canonical)
  if (canonical.some(score => score.status === 'not_calculable')) return 'invalid'
  return canonical.some(score => score.status === 'limited') ? 'limited' : 'interpretable'
}

// Authoring may stop between steps. Relax collection completeness only for
// custom draft writes; native field types, references and product constraints
// still apply. Runtime, preview, validation and publication use the full schema.
const customScaleDraftSchema = scaleDefinitionSchema.extend({
  responseSets: z.array(scaleResponseSetSchema.extend({ options: z.array(scaleResponseOptionSchema) })).min(1),
  items: z.array(scaleItemDefinitionSchema),
  scoring: scaleDefinitionSchema.shape.scoring.extend({
    itemRules: z.array(scaleItemRuleSchema),
    scores: z.array(scaleScoreDefinitionSchema.extend({
      source: z.union([
        itemSourceSchema.extend({ items: z.array(itemSourceSchema.shape.items.element) }),
        scoreSourceSchema,
      ]),
    })),
  }),
  report: scaleReportDefinitionSchema.extend({
    primaryScoreKeys: z.array(z.string().min(1)),
    scoreOrder: z.array(z.string().min(1)),
  }),
})

export interface DefinitionIssue {
  path: string
  message: string
  severity: 'error' | 'warning'
}

export interface DefinitionValidationOptions {
  instrumentClass?: 'STANDARD' | 'CUSTOM_DESCRIPTIVE'
  forPublish?: boolean
  scorerKeys?: Set<string>
  requireGoldenFixture?: boolean
  hasGoldenFixture?: boolean
}

const sameResponseValue = (left: ScaleResponseValue, right: ScaleResponseValue): boolean => (
  typeof left === typeof right && left === right
)

const hasText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0

export const validateScaleDefinition = (
  value: unknown,
  options: DefinitionValidationOptions = {},
): { definition?: ScaleDefinitionV2; issues: DefinitionIssue[] } => validateDefinition(value, options)

export const validateCustomScaleDraft = (
  value: unknown,
): { definition?: ScaleDefinitionV2; issues: DefinitionIssue[] } => validateDefinition(value, { instrumentClass: 'CUSTOM_DESCRIPTIVE' }, true)

const validateDefinition = (
  value: unknown,
  options: DefinitionValidationOptions,
  allowIncomplete = false,
): { definition?: ScaleDefinitionV2; issues: DefinitionIssue[] } => {
  const parsed = (allowIncomplete ? customScaleDraftSchema : scaleDefinitionSchema).safeParse(value)
  if (!parsed.success) {
    return {
      issues: parsed.error.issues.map((issue) => ({ path: issue.path.join('.') || 'definition', message: issue.message, severity: 'error' })),
    }
  }

  const definition = parsed.data
  const issues: DefinitionIssue[] = []
  if (options.forPublish) {
    issues.push(...validateAudienceReport(definition))
    if (definition.display.randomizeItems) {
      issues.push({ path: 'display.randomizeItems', message: 'PR25 暂不支持发布题目随机化，请关闭该选项', severity: 'error' })
    }
    definition.items.forEach((item, index) => {
      if (item.randomizeOptions) {
        issues.push({ path: `items.${index}.randomizeOptions`, message: 'PR25 暂不支持发布选项随机化，请关闭该选项', severity: 'error' })
      }
    })
  }
  const itemCodes = new Set<string>()
  const responseSetKeys = new Set<string>()
  const scoreKeys = new Set<string>()
  const responseSets = new Map<string, ScaleResponseSet>()

  definition.responseSets.forEach((set, setIndex) => {
    if (responseSetKeys.has(set.key)) issues.push({ path: `responseSets.${setIndex}.key`, message: '响应集 key 不能重复', severity: 'error' })
    responseSetKeys.add(set.key)
    responseSets.set(set.key, set)
    const values: ScaleResponseValue[] = []
    set.options.forEach((option, optionIndex) => {
      if (values.some((value) => sameResponseValue(value, option.value))) {
        issues.push({ path: `responseSets.${setIndex}.options.${optionIndex}.value`, message: '同一响应集中的 value 不能重复', severity: 'error' })
      }
      values.push(option.value)
    })
  })

  definition.items.forEach((item, itemIndex) => {
    if (itemCodes.has(item.itemCode)) issues.push({ path: `items.${itemIndex}.itemCode`, message: '题目编码不能重复', severity: 'error' })
    itemCodes.add(item.itemCode)
    if (!responseSetKeys.has(item.responseSetKey)) {
      issues.push({ path: `items.${itemIndex}.responseSetKey`, message: `响应集不存在：${item.responseSetKey}`, severity: 'error' })
    }
  })

  definition.items.forEach((item, index) => {
    if (item.attentionTarget !== undefined && item.purpose !== 'ATTENTION_CHECK') issues.push({ path: `items.${index}.attentionTarget`, message: '只有注意力题可以配置目标选项', severity: 'error' })
    if (item.attentionTarget !== undefined && !responseSets.get(item.responseSetKey)?.options.some(option => sameResponseValue(option.value, item.attentionTarget!))) issues.push({ path: `items.${index}.attentionTarget`, message: '目标选项必须属于该题响应集', severity: 'error' })
    if (isScaleQualityItem(item) && options.instrumentClass === 'STANDARD') issues.push({ path: `items.${index}.purpose`, message: '标准量表不得添加自编质量题', severity: 'error' })
  })
  if (!allowIncomplete && !definition.items.some(isScaleContentItem)) issues.push({ path: 'items', message: '量表至少需要一道计分内容题', severity: 'error' })

  const ruleByItem = new Map<string, ScaleItemRule>()
  definition.scoring.itemRules.forEach((rule, ruleIndex) => {
    if (!itemCodes.has(rule.itemCode)) issues.push({ path: `scoring.itemRules.${ruleIndex}.itemCode`, message: `计分规则引用了不存在的题目：${rule.itemCode}`, severity: 'error' })
    if (ruleByItem.has(rule.itemCode)) issues.push({ path: `scoring.itemRules.${ruleIndex}.itemCode`, message: '同一题目只能有一个计分 transform', severity: 'error' })
    const item = definition.items.find(candidate => candidate.itemCode === rule.itemCode)
    if (item && !isScaleContentItem(item) && rule.transform.type !== 'identity') issues.push({ path: `scoring.itemRules.${ruleIndex}.transform`, message: item.purpose === 'UNSCORED' ? '不计分附加题不参与反向或其他计分转换' : '质量题不参与反向或其他计分转换', severity: 'error' })
    ruleByItem.set(rule.itemCode, rule)
  })
  definition.items.forEach((item) => {
    if (isScaleContentItem(item) && !ruleByItem.has(item.itemCode)) issues.push({ path: `scoring.itemRules`, message: `缺少题目计分规则：${item.itemCode}`, severity: 'error' })
  })

  // A map transform is deliberately explicit: every score that can be
  // produced by the item's response set must have a mapped output. This
  // prevents a definition from validating successfully and failing only when
  // a rarely-used response is selected.
  definition.scoring.itemRules.forEach((rule, ruleIndex) => {
    const transform = rule.transform
    if (transform.type !== 'map') return
    const item = definition.items.find((candidate) => candidate.itemCode === rule.itemCode)
    if (!item) return
    const responseSet = responseSets.get(item.responseSetKey)
    if (!responseSet) return
    const baseScores = new Set(responseSet.options.map((option) => String(option.score)))
    baseScores.forEach((baseScore) => {
      if (!(baseScore in transform.values)) {
        issues.push({ path: `scoring.itemRules.${ruleIndex}.transform.values`, message: `transform map 未覆盖基础分值：${baseScore}`, severity: 'error' })
      }
    })
  })

  definition.scoring.scores.forEach((score, scoreIndex) => {
    if (scoreKeys.has(score.key)) issues.push({ path: `scoring.scores.${scoreIndex}.key`, message: 'score key 不能重复', severity: 'error' })
    scoreKeys.add(score.key)
    const source = score.source
    const missingPolicy = score.missingPolicy ?? definition.scoring.defaultMissingPolicy
    if (missingPolicy.type === 'mean_of_available_if_min_answered' &&
      (source.type !== 'items' || source.aggregation !== 'mean' || missingPolicy.minimumAnswered > source.items.length)) {
      issues.push({ path: `scoring.scores.${scoreIndex}.missingPolicy`, message: '有效作答均值需绑定题目、均值算法及合法最小题数', severity: 'error' })
    }
    if (source.type === 'items') {
      const sourceItems = new Set<string>()
      source.items.forEach((item) => {
        if (!itemCodes.has(item.itemCode)) issues.push({ path: `scoring.scores.${scoreIndex}.source`, message: `score 引用了不存在的题目：${item.itemCode}`, severity: 'error' })
        if (sourceItems.has(item.itemCode)) issues.push({ path: `scoring.scores.${scoreIndex}.source`, message: `score 不能重复引用题目：${item.itemCode}`, severity: 'error' })
        const sourceItem = definition.items.find(candidate => candidate.itemCode === item.itemCode)
        if (sourceItem && !isScaleContentItem(sourceItem)) issues.push({ path: `scoring.scores.${scoreIndex}.source`, message: sourceItem.purpose === 'UNSCORED' ? `不计分附加题不能纳入计分：${item.itemCode}` : `质量题不能纳入计分：${item.itemCode}`, severity: 'error' })
        sourceItems.add(item.itemCode)
      })
    } else {
      const sourceScores = new Set<string>()
      source.scores.forEach((component) => {
        if (sourceScores.has(component.scoreKey)) issues.push({ path: `scoring.scores.${scoreIndex}.source`, message: `score 不能重复引用组件：${component.scoreKey}`, severity: 'error' })
        sourceScores.add(component.scoreKey)
      })
    }
  })

  issues.push(...rawScoreFeedbackBindingIssues(definition.report.rawScoreFeedback, [...scoreKeys]))
  if (definition.report.rawScoreFeedback && options.instrumentClass === 'STANDARD') issues.push({ path: 'report.rawScoreFeedback', message: '标准量表不得使用自编原始分反馈', severity: 'error' })
  const hasCustomScorer = Boolean(definition.scoring.scorerKey)
  definition.scoring.scores.forEach((score, scoreIndex) => {
    if (hasCustomScorer && !score.range) {
      issues.push({ path: `scoring.scores.${scoreIndex}.range`, message: '使用 custom scorer 时必须声明 score range', severity: 'error' })
    }
    if (!hasCustomScorer && score.range) {
      issues.push({ path: `scoring.scores.${scoreIndex}.range`, message: '通用 scorer 的 score range 必须由响应映射和聚合规则自动推导', severity: 'error' })
    }
  })
  definition.scoring.scores.forEach((score, scoreIndex) => {
    if (score.source.type === 'scores') {
      score.source.scores.forEach((component) => {
        if (!definition.scoring.scores.some((candidate) => candidate.key === component.scoreKey)) {
          issues.push({ path: `scoring.scores.${scoreIndex}.source`, message: `score 引用了不存在的 score：${component.scoreKey}`, severity: 'error' })
        }
      })
    }
  })

  const visit = (key: string, stack: Set<string>, visited: Set<string>) => {
    if (stack.has(key)) {
      issues.push({ path: 'scoring.scores', message: `score 依赖存在循环：${key}`, severity: 'error' })
      return
    }
    if (visited.has(key)) return
    const score = definition.scoring.scores.find((candidate) => candidate.key === key)
    if (!score || score.source.type !== 'scores') {
      visited.add(key)
      return
    }
    stack.add(key)
    score.source.scores.forEach((component) => visit(component.scoreKey, stack, visited))
    stack.delete(key)
    visited.add(key)
  }
  const visited = new Set<string>()
  definition.scoring.scores.forEach((score) => visit(score.key, new Set<string>(), visited))

  const canonicalScores = definition.scoring.scores.filter((score) => score.canonical)
  if (independentDimensionVersion(definition.scoring.scoringVersion) && !usesIndependentAvailableMeans(definition)) {
    issues.push({ path: 'scoring.scoringVersion', message: '该计分版本仅用于独立维度的有效作答均值', severity: 'error' })
  }
  if (!allowIncomplete && canonicalScores.length === 0 && !usesIndependentAvailableMeans(definition)) issues.push({ path: 'scoring.scores', message: '至少需要一个 canonical score', severity: 'error' })
  const reportScoreKeys = new Set(definition.report.scoreOrder)
  definition.report.scoreOrder.forEach((key, index) => {
    if (!scoreKeys.has(key)) issues.push({ path: `report.scoreOrder.${index}`, message: `报告引用了不存在的 score：${key}`, severity: 'error' })
  })
  definition.scoring.scores.forEach((score) => {
    if (!reportScoreKeys.has(score.key)) issues.push({ path: 'report.scoreOrder', message: `报告缺少 score：${score.key}`, severity: 'error' })
  })
  const interpretationKeys = new Set(definition.report.interpretations.map((interpretation) => interpretation.scoreKey))
  if (interpretationKeys.size !== definition.report.interpretations.length) issues.push({ path: 'report.interpretations', message: '同一 score 只能配置一条主解释', severity: 'error' })
  definition.scoring.scores.forEach((score) => {
    if (!interpretationKeys.has(score.key)) issues.push({ path: 'report.interpretations', message: `报告缺少 score 解释：${score.key}`, severity: 'error' })
  })
  definition.report.interpretations.forEach((interpretation, index) => {
    if (!scoreKeys.has(interpretation.scoreKey)) issues.push({ path: `report.interpretations.${index}.scoreKey`, message: `解释引用了不存在的 score：${interpretation.scoreKey}`, severity: 'error' })
    if (interpretation.source.type === 'reference' && definition.referencePolicy.type === 'none') {
      issues.push({ path: `report.interpretations.${index}.source`, message: 'reference 解释必须对应 declared referencePolicy', severity: 'error' })
    }
  })
  const longitudinal = definition.report.audienceContract?.longitudinalMetricKeys ?? []
  if (new Set(longitudinal).size !== longitudinal.length || longitudinal.some(key => !scoreKeys.has(key)))
    issues.push({path:'report.audienceContract.longitudinalMetricKeys',message:'本人纵向指标必须是不重复的已有计分指标子集',severity:'error'})
  const audience = definition.report.audienceContract
  if (longitudinal.length && !(audience?.respondent === 'STUDENT_SELF' && audience.audience === 'student' && definition.respondentType === 'participant_self_report'
    || audience?.respondent === 'ADULT_SELF' && audience.audience === 'teacher' && ['participant_self_report','teacher_self_report'].includes(definition.respondentType)))
    issues.push({path:'report.audienceContract.longitudinalMetricKeys',message:'本人纵向披露只适用于明确的学生或教师 SELF 数值反馈',severity:'error'})
  definition.report.primaryScoreKeys.forEach((key) => {
    if (!scoreKeys.has(key)) issues.push({ path: 'report.primaryScoreKeys', message: `报告主 score 不存在：${key}`, severity: 'error' })
  })

  if (definition.referencePolicy.type === 'declared') {
    if (definition.referencePolicy.selections.length === 0) issues.push({ path: 'referencePolicy.selections', message: 'declared referencePolicy 至少需要一条 selection', severity: 'error' })
    const selectionKeys = new Set<string>()
    definition.referencePolicy.selections.forEach((selection) => {
      if (!scoreKeys.has(selection.scoreKey)) issues.push({ path: 'referencePolicy.selections', message: `reference 选择了不存在的 score：${selection.scoreKey}`, severity: 'error' })
      const selectionKey = `${selection.scoreKey}:${selection.referenceVersion}:${selection.referenceKind}`
      if (selectionKeys.has(selectionKey)) issues.push({ path: 'referencePolicy.selections', message: 'reference selection 不能重复', severity: 'error' })
      selectionKeys.add(selectionKey)
    })
  }

  if (options.instrumentClass === 'CUSTOM_DESCRIPTIVE') {
    if (definition.referencePolicy.type !== 'none') issues.push({ path: 'referencePolicy', message: '自定义描述性量表不能配置群体参考', severity: 'error' })
    if (definition.scoring.scorerKey) issues.push({ path: 'scoring.scorerKey', message: '自定义描述性量表不能使用 custom scorer', severity: 'error' })
    if (definition.responseSets.length !== 1) issues.push({ path: 'responseSets', message: '自定义描述性量表只能使用一套共享响应选项', severity: 'error' })
    const sharedResponseSetKey = definition.responseSets[0]?.key
    definition.items.forEach((item, itemIndex) => {
      if (!item.required) issues.push({ path: `items.${itemIndex}.required`, message: '自定义描述性量表必须完整作答', severity: 'error' })
      if (sharedResponseSetKey && item.responseSetKey !== sharedResponseSetKey) issues.push({ path: `items.${itemIndex}.responseSetKey`, message: '自定义描述性量表的题目必须使用共享响应集', severity: 'error' })
    })
    definition.scoring.itemRules.forEach((rule, ruleIndex) => {
      if (rule.transform.type === 'map') issues.push({ path: `scoring.itemRules.${ruleIndex}.transform`, message: '自定义描述性量表只支持 identity 或 reverse', severity: 'error' })
    })
    if (definition.scoring.defaultMissingPolicy.type !== 'complete_required') issues.push({ path: 'scoring.defaultMissingPolicy', message: '自定义描述性量表必须使用 complete_required', severity: 'error' })
    definition.scoring.scores.forEach((score, scoreIndex) => {
      const policy = score.missingPolicy ?? definition.scoring.defaultMissingPolicy
      if (policy.type !== 'complete_required') issues.push({ path: `scoring.scores.${scoreIndex}.missingPolicy`, message: '自定义描述性量表必须使用 complete_required', severity: 'error' })
      if (score.source.type !== 'items') issues.push({ path: `scoring.scores.${scoreIndex}.source`, message: '自定义描述性量表只支持直接按题目计分', severity: 'error' })
      if (score.source.type === 'items') {
        if (score.source.aggregation !== 'sum' && score.source.aggregation !== 'mean') issues.push({ path: `scoring.scores.${scoreIndex}.source.aggregation`, message: '自定义描述性量表只支持 sum 或 mean', severity: 'error' })
        score.source.items.forEach((item, itemIndex) => {
          if (item.weight !== 1) issues.push({ path: `scoring.scores.${scoreIndex}.source.items.${itemIndex}.weight`, message: '自定义描述性量表不支持题目权重', severity: 'error' })
        })
      }
    })
    definition.report.interpretations.forEach((interpretation, interpretationIndex) => {
      if (interpretation.source.type !== 'score_only') issues.push({ path: `report.interpretations.${interpretationIndex}.source`, message: '自定义描述性量表只能使用 score_only 解释', severity: 'error' })
      if (interpretation.bands.length > 0) issues.push({ path: `report.interpretations.${interpretationIndex}.bands`, message: '自定义描述性量表不能配置 cutoff 区间', severity: 'error' })
    })
  }
  if (definition.scoring.defaultMissingPolicy.type === 'source_defined' && !definition.scoring.scorerKey) {
    issues.push({ path: 'scoring.defaultMissingPolicy', message: 'source_defined 必须配置 scorerKey', severity: 'error' })
  }
  definition.scoring.scores.forEach((score, scoreIndex) => {
    if ((score.missingPolicy ?? definition.scoring.defaultMissingPolicy).type === 'source_defined' && !definition.scoring.scorerKey) {
      issues.push({ path: `scoring.scores.${scoreIndex}.missingPolicy`, message: 'source_defined 必须配置 scorerKey', severity: 'error' })
    }
  })
  if (definition.scoring.scorerKey && options.scorerKeys && !options.scorerKeys.has(definition.scoring.scorerKey)) {
    issues.push({ path: 'scoring.scorerKey', message: `未注册的 scorerKey：${definition.scoring.scorerKey}`, severity: 'error' })
  }

  if (options.forPublish) {
    if (!hasText(definition.source.title) && !hasText(definition.source.citation)) issues.push({ path: 'source', message: '发布前必须填写来源', severity: 'error' })
    // Copyright declarations remain truthful metadata, not a publication gate.
    if (!hasText(definition.report.disclaimer)) issues.push({ path: 'report.disclaimer', message: '发布前必须填写免责声明', severity: 'error' })
    if (options.requireGoldenFixture && !options.hasGoldenFixture) issues.push({ path: 'goldenFixture', message: '标准量表缺少 golden scoring fixture', severity: 'error' })
  }

  const referencePolicy = definition.referencePolicy
  if (referencePolicy.type === 'declared') {
    definition.report.interpretations.forEach((interpretation, interpretationIndex) => {
      const source = interpretation.source
      if (source.type !== 'reference') return
      const selected = referencePolicy.selections.some((selection) => (
        selection.scoreKey === interpretation.scoreKey
          && selection.referenceVersion === source.referenceVersion
          && selection.referenceKind === source.referenceKind
      ))
      if (!selected) {
        issues.push({ path: `report.interpretations.${interpretationIndex}.source`, message: '主解释来源必须对应 referencePolicy 中的 selection', severity: 'error' })
      }
    })
  }

  if (definition.license.status === 'self_authored' && options.instrumentClass !== 'STANDARD') {
    issues.push({ path: 'license', message: '自有内容将按描述性自定义量表展示', severity: 'warning' })
  }

  return { definition, issues }
}

const stableValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stableValue)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, stableValue(child)]))
  }
  return value
}

const computeScaleDefinitionHash = (definition: ScaleDefinitionV2): string => (
  createHash('sha256').update(JSON.stringify(stableValue(definition.versionAxes ? { schemaVersion: definition.schemaVersion, versionAxes: definition.versionAxes, respondentType: definition.respondentType, display: definition.display, responseSets: definition.responseSets, items: definition.items, scoring: definition.scoring } : definition))).digest('hex')
)

const cachedScaleDefinitionHashes = new WeakMap<ScaleDefinitionV2, string>()

export const hashScaleDefinition = (definition: ScaleDefinitionV2): string => {
  if (!hasImmutableCanonicalValue(definition)) return computeScaleDefinitionHash(definition)
  const cached = cachedScaleDefinitionHashes.get(definition)
  if (cached !== undefined) return cached
  const computed = computeScaleDefinitionHash(definition)
  cachedScaleDefinitionHashes.set(definition, computed)
  return computed
}

export const createCustomScaleDefinition = (): ScaleDefinitionV2 => ({
  schemaVersion: 2,
  respondentType: 'participant_self_report',
  source: {},
  license: { status: 'self_authored', redistribution: 'allowed' },
  display: { randomizeItems: false },
  responseSets: [{
    key: 'default',
    options: [
      { value: 'option_1', label: '选项 1', score: 1 },
      { value: 'option_2', label: '选项 2', score: 2 },
      { value: 'option_3', label: '选项 3', score: 3 },
      { value: 'option_4', label: '选项 4', score: 4 },
      { value: 'option_5', label: '选项 5', score: 5 },
    ],
  }],
  items: [],
  scoring: {
    scoringVersion: '2.0.0',
    itemRules: [],
    defaultMissingPolicy: { type: 'complete_required' },
    scores: [],
  },
  report: {
    reportVersion: 'scale-report-v2',
    primaryScoreKeys: [],
    scoreOrder: [],
    interpretations: [],
    limitations: ['这是自定义描述性量表结果，不提供人口常模或诊断结论。'],
    disclaimer: '量表结果仅反映本次作答，不构成医学诊断或人口常模。',
  },
  referencePolicy: { type: 'none' },
})

export const itemForCode = (definition: ScaleDefinitionV2, itemCode: string): ScaleItemDefinition | undefined => (
  definition.items.find((item) => item.itemCode === itemCode)
)

export const responseSetForItem = (definition: ScaleDefinitionV2, item: ScaleItemDefinition): ScaleResponseSet => {
  const responseSet = definition.responseSets.find((candidate) => candidate.key === item.responseSetKey)
  if (!responseSet) throw new Error(`响应集不存在：${item.responseSetKey}`)
  return responseSet
}

const cachedRunnerDefinitions = new WeakMap<ScaleDefinitionV2, {
  schemaVersion: ScaleDefinitionV2['schemaVersion']
  respondentType: ScaleDefinitionV2['respondentType']
  display: ScaleDefinitionV2['display']
  items: any[]
}>()

const buildRunnerDefinition = (definition: ScaleDefinitionV2) => {
  const responseSetsByKey = new Map<string, ScaleResponseSet>()
  for (const responseSet of definition.responseSets ?? []) {
    responseSetsByKey.set(responseSet.key, responseSet)
  }
  return {
    schemaVersion: definition.schemaVersion,
    respondentType: definition.respondentType,
    display: definition.display,
    items: [...definition.items].sort((left, right) => left.sortOrder - right.sortOrder).map(({ attentionTarget: _target, purpose: _purpose, ...item }) => {
      const responseSet = responseSetsByKey.get(item.responseSetKey)
      if (!responseSet) throw new Error(`响应集不存在：${item.responseSetKey}`)
      return {
        ...item,
        ...(item.materials ? { materials: item.materials.map(publicMaterial) } : {}),
        options: responseSet.options.map(({ value, label }) => ({ value, label })),
      }
    }),
  }
}

export const runnerDefinition = (definition: ScaleDefinitionV2) => {
  if (!hasImmutableCanonicalValue(definition)) return buildRunnerDefinition(definition)
  let cached = cachedRunnerDefinitions.get(definition)
  if (!cached) {
    cached = buildRunnerDefinition(definition)
    cachedRunnerDefinitions.set(definition, cached)
  }
  return {
    ...cached,
    items: [...cached.items],
  }
}
