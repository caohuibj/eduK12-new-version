import { join } from 'node:path'
import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../assessment-runtime/canonical'
import { readFrozenStudentBank, StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { formSchema, getMathSupportTool } from './catalog'
import {
  mathLearningBand, mathLearningConfigVersion, mathLearningMaterialSha256, mathLearningModuleId, mathLearningVersion,
  type MathLearningConfig, type MathLearningType,
} from './learning-identity'

const text = z.string().min(1)
const choice = z.enum(['A', 'B', 'C', 'D'])
const tier = z.union([z.literal(1), z.literal(2), z.literal(3)])
const item = z.object({
  item_id: text, prompt: text, options: z.array(z.object({ key: choice, text }).strict()).min(2).max(4), answer_key: choice,
}).refine(row => new Set(row.options.map(option => option.key)).size === row.options.length
  && new Set(row.options.map(option => option.text)).size === row.options.length
  && row.options.some(option => option.key === row.answer_key))
const arithmeticItem = z.object({
  ...item.shape, answer_text: text, rationale: text, hint: text, tier, facet: text,
  response_type: z.literal('single_choice'), generation_variant: z.number().int().optional(),
}).refine(row => new Set(row.options.map(option => option.key)).size === 4
  && new Set(row.options.map(option => option.text)).size === 4
  && row.options.some(option => option.key === row.answer_key && option.text === row.answer_text))
const card = z.object({
  rule_id: text, title: text, rule_text: text, instruction: text,
  examples: z.array(z.object({ input: z.number(), output: z.number() }).strict()).length(2),
  hint: text, rule_math_is_original_label: z.literal(true),
})
const ruleItem = z.object({ ...item.shape, rule_id: text, answer_text: text, rationale: text, input: z.number(), hint: text })
  .refine(row => new Set(row.options.map(option => option.key)).size === 4 && new Set(row.options.map(option => option.text)).size === 4
    && row.options.some(option => option.key === row.answer_key && option.text === row.answer_text))
const base = z.object({
  module_id: text, band: mathLearningBand, form: formSchema, label: text,
  engine_version: z.literal(mathLearningVersion), scoring_version: z.literal(mathLearningVersion),
  config_version: text, report_version: z.literal(mathLearningVersion), presentation_version: z.literal(mathLearningVersion),
  publication_status: z.literal('DRAFT'), scientific_status: z.literal('PILOT'),
  independent_from_s2: z.literal(true), answer_keys_server_only: z.literal(true), original_authored: z.literal(true),
  maximum_item_ms: z.union([z.literal(45_000), z.literal(60_000)]), budget_minutes: z.number().positive(),
  required_exposure: z.array(text).nonempty(),
})
const challenge = base.extend({
  test_type: z.literal('ml_math_challenge'), practice: z.array(arithmeticItem).length(2), calibration: z.array(arithmeticItem).length(12),
  execution_pool: z.object({ '1': z.array(arithmeticItem).length(12), '2': z.array(arithmeticItem).length(12),
    '3': z.array(arithmeticItem).length(12) }).strict(),
  rounds: z.array(z.object({ round: z.number().int().min(1).max(12), higher_reward: tier, lower_reward: z.literal(1),
    higher_side: z.enum(['left', 'right']), execution_item_index: z.number().int().min(0).max(11),
    display_names: z.object({ lower: text, higher: text }).strict(), choice_locked_before_execution: z.literal(true) }).strict()).length(12),
  practice_retry_limit: z.literal(1), reward_is_virtual: z.literal(true), minimum_valid_choices: z.literal(8),
})
export type MathChallengeMaterial = z.infer<typeof challenge>
export const mathLearningDecision = z.enum(['retry', 'hint_retry', 'skip'])
const reengage = base.extend({
  test_type: z.literal('ml_math_reengage'), practice: z.array(arithmeticItem).length(2), items: z.array(arithmeticItem).length(6),
  choice_options: z.array(z.object({ key: mathLearningDecision, label: text })).length(3),
  error_feedback: text, correct_feedback: text, timeout_feedback: text,
  maximum_retries_per_item: z.literal(1), timeout_creates_error_opportunity: z.literal(false),
  minimum_error_opportunities_for_rate: z.literal(3), minimum_retry_responses_for_accuracy: z.literal(3),
})
export type MathReengagementMaterial = z.infer<typeof reengage>
const monitor = base.extend({
  test_type: z.literal('ml_math_monitor'), practice: z.array(item).length(2),
  learning_cards: z.array(card).length(8), learning_ms_per_card: z.literal(12_000), rest_ms: z.literal(10_000),
  test_items: z.array(ruleItem).length(8), judgment_prompt: text,
  probability_options: z.array(z.number().int().min(0).max(100)).min(5).max(11),
  maximum_judgment_ms: z.union([z.literal(45_000), z.literal(60_000)]), judgment_before_options: z.literal(true),
  judgment_then_answer_within_item: z.literal(true), practice_retry_limit: z.literal(1), minimum_paired_items: z.literal(6),
})
export type MathMonitorMaterial = z.infer<typeof monitor>
const round = z.object({
  round: z.union([z.literal(1), z.literal(2)]), group: z.enum(['X', 'Y']), condition: z.enum(['self', 'assigned']),
  learning_cards: z.array(card).length(12), pretest: z.array(ruleItem).length(12), posttest: z.array(ruleItem).length(12),
  assigned_indices_zero_based: z.array(z.number().int().min(0).max(11)).length(4),
  self_select_count: z.literal(4), restudy_ms_per_card: z.literal(6_000), total_restudy_ms: z.literal(24_000),
})
const restudy = base.extend({
  test_type: z.literal('ml_math_restudy'), practice: z.array(item).length(2),
  initial_learning_ms_per_card: z.literal(6_000), rounds: z.array(round).length(2), minimum_paired_items_per_round: z.literal(9),
  pre_feedback: z.object({ requires_all_12_locked: z.literal(true), allow_skipped_item_view: z.literal(true),
    single_current_round_item_only: z.literal(true), show_correct_option_and_own_choice: z.literal(true),
    list_displays: z.literal('item_id,response_state'), optional_view: z.literal(true), same_for_both_conditions: z.literal(true),
    closes_atomically_on: z.literal('start_restudy'), post_feedback: z.literal(false), store_view_content_in_final: z.literal(false),
  }).strict(),
  phase_break_policy: z.object({ allowed_phase: z.literal('round_break'), after: z.literal('all_12_posttest_slots_terminal'),
    before: z.literal('next_round_initial_learning'), per_round_segment_limit_ms: z.literal(1_200_000), next_round_requires_explicit_resume: z.literal(true),
    does_not_invalidate_completed_round: z.literal(true), cross_day_gain_difference: z.null(), on_segment_limit: text,
  }).strict(),
})
export type MathRestudyMaterial = z.infer<typeof restudy>
const moduleSchema = z.discriminatedUnion('test_type', [challenge, reengage, monitor, restudy])
export type MathLearningMaterial = z.infer<typeof moduleSchema>
export type MathLearningItem = z.infer<typeof item>
const bank = z.object({ schema_version: z.literal(1), version: z.literal(mathLearningVersion), locale: z.literal('zh-CN'),
  forms_equated: z.literal(false), modules: z.array(moduleSchema).length(40),
})
let cache: { path: string; modules: ReadonlyMap<string, MathLearningMaterial> } | undefined

const distinct = (values: readonly unknown[]) => new Set(values).size === values.length
function uniqueItems(rows: readonly MathLearningItem[]) {
  return distinct(rows.map(row => row.item_id))
}
function cardsMatch(cards: Array<z.infer<typeof card>>, items: Array<z.infer<typeof ruleItem>>) {
  return distinct(cards.map(card => card.rule_id)) && cards.every((card, i) =>
    card.rule_id === items[i]?.rule_id && distinct([...card.examples.map(example => example.input), items[i].input]))
}

function validFrozenMaterial(module: MathLearningMaterial) {
  if (module.test_type === 'ml_math_challenge') {
    const all = [...module.practice, ...module.calibration, ...Object.values(module.execution_pool).flat()]
    return uniqueItems(all) && distinct(all.map(item => item.prompt))
      && ([1, 2, 3] as const).every(level => module.calibration.filter(item => item.tier === level).length === 4
        && module.execution_pool[level].every(item => item.tier === level)
        && module.rounds.filter(round => round.higher_reward === level).length === 4)
      && module.rounds.filter(round => round.higher_side === 'left').length === 6
      && module.rounds.every((round, i) => round.round === i + 1 && round.execution_item_index === i)
  }
  if (module.test_type === 'ml_math_reengage') {
    return uniqueItems([...module.practice, ...module.items]) && module.items.every((item, i) => item.tier === (i < 3 ? 2 : 3))
      && distinct(module.choice_options.map(option => option.key))
  }
  if (module.test_type === 'ml_math_monitor') {
    const interval = module.band === 'P1' || module.band === 'P2' ? 25 : 10
    return module.probability_options.length === 100 / interval + 1
      && module.probability_options.every((anchor, i) => anchor === i * interval)
      && uniqueItems([...module.practice, ...module.test_items]) && cardsMatch(module.learning_cards, module.test_items)
  }
  return uniqueItems([...module.practice, ...module.rounds.flatMap(round => [...round.pretest, ...round.posttest])])
    && module.rounds.every((round, i) => round.round === i + 1 && round.group === (i === 0 ? 'X' : 'Y')
      && round.condition === ((module.form === 'A') === (i === 0) ? 'self' : 'assigned')
      && distinct(round.assigned_indices_zero_based) && cardsMatch(round.learning_cards, round.pretest)
      && cardsMatch(round.learning_cards, round.posttest) && round.pretest.every((item, index) => item.input !== round.posttest[index].input))
}

export function loadMathLearningBank(directory: string | undefined = process.env.MATH_SUPPORT_PRIVATE_BANK_DIRECTORY) {
  if (!directory) throw new StudentDevelopmentProtocolError('MATERIAL_UNAVAILABLE')
  const path = join(directory, 'learning_task_banks.json')
  if (cache?.path === path) return cache.modules
  const { modules } = bank.parse(readFrozenStudentBank(path, mathLearningMaterialSha256))
  const index = new Map<string, MathLearningMaterial>()
  for (const module of modules) {
    const tool = getMathSupportTool(module.module_id)
    const config = { band: module.band, form: module.form }
    if (index.has(module.module_id) || module.module_id !== mathLearningModuleId(module.test_type, config)
      || tool.kind !== 'COGNITIVE_LEARNING' || tool.band !== module.band || tool.form !== module.form || tool.testType !== module.test_type
      || tool.configVersion !== module.config_version || module.config_version !== mathLearningConfigVersion(config)
      || tool.engineVersion !== module.engine_version || tool.scoringVersion !== module.scoring_version || tool.reportVersion !== module.report_version
      || !validFrozenMaterial(module)) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    index.set(module.module_id, retainImmutableCanonicalValue(module))
  }
  cache = { path, modules: index }
  return cache.modules
}

export function bindMathLearningMaterial(testType: MathLearningType, config: MathLearningConfig) {
  const moduleId = mathLearningModuleId(testType, config)
  const material = loadMathLearningBank().get(moduleId)
  if (!material || material.test_type !== testType || material.band !== config.band || material.form !== config.form)
    throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  return { material, bindingHash: canonicalHash({ moduleId, testType, config }) }
}

export const projectMathLearningItem = (item: MathLearningItem) =>
  ({ itemId: item.item_id, prompt: item.prompt, choices: item.options })
