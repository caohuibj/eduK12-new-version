import { join } from 'node:path'
import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../assessment-runtime/canonical'
import { readFrozenStudentBank, StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { bandSchema, getMathSupportTool, type MathSupportBand } from './catalog'
import adapters from './materials/adapters.json'

export const situationBankSha256 = '4d7d0243b8fbf6c65c0b126cda79161789201cfa923b708ae62812979de85cf7'
const option = z.object({ option_id: z.string().min(1), position: z.number().int().positive(), text: z.string().min(1) })
const level = z.number().int().min(0).max(3)
const bounds = z.array(z.object({ value: level, label: z.string().min(1) }).strict()).length(4)
  .refine(values => values.every((row, i) => row.value === i))
const respondent = z.enum(['PARENT', 'TEACHER'])
const sceneBase = z.object({
  scenario_id: z.string(), version: z.literal('1.0.0'), band: bandSchema, respondent_type: respondent,
  stem: z.string().min(1), question: z.string().min(1), total_score: z.null(), time_limit_seconds: z.null(),
  publication_status: z.literal('DRAFT'), scientific_maturity: z.literal('PILOT'),
})
const behavior = sceneBase.extend({
  response_type: z.literal('independent_rating'),
  purpose: z.literal('REFLECTION_ON_SUPPORT_CHOICES'), score_rule: z.literal('none'),
  response_options: bounds,
  options: z.array(option.extend({
    structural_code: z.string(), descriptive_label: z.string(), feedback: z.string().min(1),
    action_id: z.string(), correct: z.null(), weight: z.null(),
  })).length(4),
  optional_other_text: z.object({ label: z.string().min(1), max_length: z.literal(200), scored: z.literal(false) }).optional(),
})
const single = sceneBase.extend({
  response_type: z.literal('single_choice'),
  purpose: z.literal('ITEM_SPECIFIC_MATHEMATICAL_EVIDENCE'),
  options: z.array(option.extend({ correct: z.boolean(), rationale: z.string().min(1) })).length(4),
  correct_option_id: z.string(),
})
const situation = z.discriminatedUnion('response_type', [behavior, single])
type Scene = z.infer<typeof situation>
const bankSchema = z.object({
  version: z.literal('1.0.0'), locale: z.literal('zh-CN'), scenarios: z.array(situation).length(42),
})

let cached: { path: string; scenes: ReadonlyMap<string, Scene> } | undefined

function readSituationBank(directory: string | undefined = process.env.MATH_SUPPORT_PRIVATE_BANK_DIRECTORY) {
  if (!directory) throw new StudentDevelopmentProtocolError('MATERIAL_UNAVAILABLE')
  const path = join(directory, 'situations.json')
  if (cached?.path === path) return cached.scenes
  const { scenarios } = bankSchema.parse(readFrozenStudentBank(path, situationBankSha256))
  const scenes = new Map<string, Scene>()
  for (const scene of scenarios) {
    if (scenes.has(scene.scenario_id) || new Set(scene.options.map(row => row.option_id)).size !== 4
      || scene.options.some((row, i) => row.position !== i + 1)
      || scene.response_type === 'single_choice' && (scene.respondent_type !== 'TEACHER'
        || scene.options.filter(row => row.correct).length !== 1
        || !scene.options.find(row => row.correct && row.option_id === scene.correct_option_id))) {
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    }
    scenes.set(scene.scenario_id, retainImmutableCanonicalValue(scene))
  }
  cached = { path, scenes }
  return scenes
}

export function describeMathSituationMaterial(toolId: string, band: MathSupportBand) {
  const tool = getMathSupportTool(toolId)
  const role = tool.respondentPurpose === 'PARENT_SELF' ? 'PARENT'
    : tool.respondentPurpose === 'TEACHER_CLASS_SELF' ? 'TEACHER' : null
  if (!role || tool.kind !== 'SITUATIONAL' || tool.band !== band || !tool.sourceIds
    || tool.sourceIds.length !== (role === 'PARENT' ? 3 : 4) || tool.sourceIds.length !== tool.itemCount || new Set(tool.sourceIds).size !== tool.sourceIds.length) {
    throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  }
  const scenarioIds = [...tool.sourceIds].sort()
  const materialHash = situationBankSha256
  return { toolId, band, role, scenarioIds, materialHash, version: '1.0.0',
    identityHash: canonicalHash({ toolId, band, role, scenarioIds, materialHash, version: '1.0.0' }) } as const
}

export function loadMathSituationModule(toolId: string, band: MathSupportBand, directory?: string) {
  const identity = describeMathSituationMaterial(toolId, band)
  const bank = readSituationBank(directory)
  const scenes = identity.scenarioIds.map(sceneId => {
    const scene = bank.get(sceneId)
    if (!scene || scene.band !== band || scene.respondent_type !== identity.role) {
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    }
    return scene
  })
  if (scenes.some((scene, i) => (scene.response_type === 'single_choice') !== (identity.role === 'TEACHER' && i === 0))) {
    throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  }
  return retainImmutableCanonicalValue({ identity, scenes })
}

type Module = ReturnType<typeof loadMathSituationModule>

export function projectMathSituationQuestions(module: Module) {
  return {
    identity: module.identity,
    scenes: module.scenes.map(scene => ({
      scenarioId: scene.scenario_id, stem: scene.stem, question: scene.question, mode: scene.response_type,
      choices: scene.options.map(({ option_id, text }) => ({ optionId: option_id, text })),
      ...(scene.response_type === 'independent_rating' ? {
        ratingOptions: scene.response_options,
        ...(scene.optional_other_text ? { otherWhenAllZero: { label: scene.optional_other_text.label, maxLength: 200 } } : {}),
      } : { missingOptions: [{ value: 'NOT_EXPOSED', label: '尚未接触' }, { value: 'DECLINED', label: '暂不回答' }] }),
    })),
  }
}

const missing = z.enum(Object.keys(adapters.missingMappings.situational))
const rating = z.object({ optionId: z.string(), value: level.nullable(), missingReason: missing.optional() }).strict()
  .refine(row => (row.value === null) === (row.missingReason !== undefined))
const selected = z.object({ optionId: z.string().nullable(), missingReason: missing.optional() }).strict()
  .refine(row => (row.optionId === null) === (row.missingReason !== undefined))
const responseSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('independent_rating'), scenarioId: z.string(), ratings: z.array(rating).max(4),
    otherText: z.string().trim().min(1).max(200).optional() }).strict(),
  z.object({ mode: z.literal('single_choice'), scenarioId: z.string(), selection: selected }).strict(),
])
const missingMapping: Record<string, string> = adapters.missingMappings.situational

/** Used on authoritative FINAL inputs. A separate authorization check gates feedback to the respondent. */
export function normalizeMathSituationFinal(module: Module, input: unknown) {
  const responses = z.array(responseSchema).max(module.scenes.length).parse(input)
  const byId = new Map(responses.map(response => [response.scenarioId, response]))
  if (byId.size !== responses.length || responses.some(response =>
    !module.scenes.some(scene => scene.scenario_id === response.scenarioId && scene.response_type === response.mode))) {
    throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  }
  const scenes = module.scenes.map(scene => {
    const raw = byId.get(scene.scenario_id)
    const scenarioId = scene.scenario_id
    if (scene.response_type === 'single_choice') {
      const selection = raw?.mode === 'single_choice' ? raw.selection : { optionId: null, missingReason: 'UNANSWERED' }
      const picked = scene.options.find(row => row.option_id === selection.optionId)
      if (selection.optionId !== null && !picked) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
      const keyed = scene.options.find(row => row.correct)!
      return { scenarioId, mode: scene.response_type, selectedOptionId: picked?.option_id ?? null,
        sourceMissingReason: selection.missingReason ?? null,
        missingReason: selection.missingReason ? missingMapping[selection.missingReason] : null,
        correct: picked?.correct ?? null,
        feedback: { correctOptionId: keyed.option_id, rationale: keyed.rationale,
          selectedRationale: picked?.rationale ?? null },
      }
    }
    const entries = raw?.mode === 'independent_rating' ? raw.ratings : []
    const ratings = new Map(entries.map(row => [row.optionId, row]))
    if (ratings.size !== entries.length || entries.some(row => !scene.options.some(option => option.option_id === row.optionId))) {
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    }
    const facts = scene.options.map(option => {
      const row = ratings.get(option.option_id)
      const value = row?.value ?? null
      const sourceMissingReason = value === null ? row?.missingReason ?? 'UNANSWERED' : null
      return { optionId: option.option_id, value, sourceMissingReason,
        missingReason: sourceMissingReason ? missingMapping[sourceMissingReason] : null,
        feedback: option.feedback, actionId: option.action_id,
      }
    })
    const otherWhenAllZero = Boolean(scene.optional_other_text) && facts.every(row => row.value === 0)
    const otherText = raw?.mode === 'independent_rating' ? raw.otherText : undefined
    if (otherText && !otherWhenAllZero) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    return { scenarioId, mode: scene.response_type, ratings: facts, otherWhenAllZero, otherText: otherText ?? null }
  })
  return { identity: module.identity, scenes }
}
