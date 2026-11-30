import { z } from 'zod'
import type { FormQuestion } from '../assessment-core/form/definition'
import { canonicalHash, retainImmutableCanonicalValue } from '../assessment-runtime/canonical'
import {
  compositeFormSectionDefinitionHash, type CompositeFormSectionItem, type CompositeSection,
} from '../assessment-runtime/form-section-definition'
import type { CompositePublicationFormSectionSlot } from '../assessment-runtime/composite-publication-plan'
import { normalizeTypedCompositeSection, validateTypedCompositeSectionDefinition, type TypedFormValue } from '../assessment-runtime/typed-form'
import { bandSchema, getMathSupportTool, type MathSupportBand } from './catalog'
import adultSource from './materials/adult_forms.json'
import studentSource from './materials/student_forms.json'

const sourceOption = z.object({ value: z.string().min(1), label: z.string().min(1) }).strict()
const fieldDefinition = z.object({
  field_id: z.string().optional(), id: z.string().optional(), label: z.string().min(1), required: z.boolean(),
  type: z.enum(['single_choice', 'multi_choice', 'single_select', 'multi_select', 'integer', 'text']),
  options: z.array(sourceOption).optional(), options_by_band: z.partialRecord(bandSchema, z.array(sourceOption)).optional(),
  exclusive_options: z.array(z.string()).optional(), max_selected: z.number().int().positive().optional(),
  minimum: z.number().int().optional(), maximum: z.number().int().optional(),
  max_length: z.number().int().positive().optional(),
  show_if: z.object({ field: z.string(), equals: z.string() }).strict().optional(),
  other_text: z.object({ max_characters: z.number().int().positive(), required: z.literal(false) }).strict().optional(),
}).refine(field => Boolean(field.field_id) !== Boolean(field.id))
type SourceField = z.input<typeof fieldDefinition>

const fieldList = z.array(fieldDefinition).nonempty()
const studyForms = z.array(z.object({
  form_key: z.string(), name: z.string(), band: bandSchema, fields: fieldList, version: z.string(),
})).length(6).parse(studentSource.forms)
const postSession = z.object({
  form_key: z.string(), bands: z.array(bandSchema), fields: fieldList, version: z.string(),
}).parse(studentSource.post_session)
const conversation = z.object({
  form_key: z.string(), band: z.literal('K'), version: z.string(), instructions: z.string(),
  questions: z.array(z.object({ field_id: z.string(), prompt: z.string() }).strict()).length(4),
  response: z.object({
    max_characters: z.number().int().positive(), missing_reasons: z.tuple([
      z.literal('declined'), z.literal('no_response'), z.literal('not_administered'),
    ]),
  }),
}).parse(studentSource.k_interview)
const adults = z.array(z.object({
  form_id: z.string(), fields: fieldList, respondent_type: z.enum(['PARENT', 'TEACHER']),
})).length(3).parse(adultSource.forms)
const adultTitles: Record<string, string> = {
  math_parent_context: '家长填写前的情况',
  math_teacher_class_context: '班级数学教学情况',
  math_teacher_student_context: '学生数学学习观察情况',
}
const reasonLabels = {
  declined: '孩子暂不回答', no_response: '没有回应', not_administered: '这道问题未提问',
}
const formBankHashes = { student: canonicalHash(studentSource), adult: canonicalHash(adultSource) }
const formPolicy = { version: 3, requiredRefusal: 'BLOCK_SUBMIT', hiddenRequired: 'EXEMPT' } as const

function stableKey(id: string) {
  const key = id.toLowerCase().replace(/\./g, '_')
  return /^[a-z]/.test(key) ? key : 'option_' + key
}

function questionFor(raw: SourceField, band: MathSupportBand) {
  const sourceId = raw.field_id ?? raw.id!
  const options = raw.options_by_band ? raw.options_by_band[band] : raw.options
  const itemKey = stableKey(sourceId)
  const type: FormQuestion['type'] =
    raw.type === 'integer' ? 'NUMBER' :
    raw.type === 'text' ? 'SHORT_TEXT' :
    raw.type.startsWith('multi') ? 'MULTIPLE' : 'SINGLE'
  const question: FormQuestion = {
    itemKey, type, prompt: raw.label, required: raw.required,
    options: (options ?? []).map(option => ({ optionKey: stableKey(option.value), label: option.label })),
    rows: [],
    ...(raw.exclusive_options ? { exclusiveOptionKeys: raw.exclusive_options.map(stableKey) } : {}),
    ...(raw.max_selected ? { maxSelections: raw.max_selected } : {}),
    ...(raw.show_if ? { displayIf: { itemKey: stableKey(raw.show_if.field), operator: 'EQUALS', optionKey: stableKey(raw.show_if.equals) } } : {}),
    ...(raw.other_text ? { otherOptionKey: 'other', otherMaxLength: raw.other_text.max_characters } : {}),
    ...(type === 'NUMBER' ? { integerOnly: true, min: raw.minimum!, max: raw.maximum! } : {}),
    ...(type === 'SHORT_TEXT' ? { maxLength: raw.max_length! } : {}),
  }
  return { sourceId, question, sourceOptionIds: Object.fromEntries((options ?? []).map(option => [stableKey(option.value), option.value])) }
}

function selectForm(toolId: string, band: MathSupportBand) {
  const form = studyForms.find(value => value.form_key === toolId && value.band === band)
  if (form) return { bank: 'student' as const, fields: form.fields, title: form.name, description: null }
  if (toolId === postSession.form_key && postSession.bands.includes(band)) {
    return { bank: 'student' as const, fields: postSession.fields, title: '这次作答的感受', description: null }
  }
  if (toolId === conversation.form_key && band === 'K') {
    const fields: SourceField[] = conversation.questions.flatMap(({ field_id, prompt }) => [
      { field_id: field_id + '.child_verbatim', label: prompt + '（记录孩子原话）',
        type: 'text', required: false, max_length: conversation.response.max_characters },
      { field_id: field_id + '.adult_observation', label: '记录孩子的动作或当时的情况',
        type: 'text', required: false, max_length: conversation.response.max_characters },
      { field_id: field_id + '.missing_reason', label: '没有记录时，可选择原因',
        type: 'single_select', required: false,
        options: conversation.response.missing_reasons.map(value => ({ value, label: reasonLabels[value] })) },
    ])
    return { bank: 'student' as const, fields, title: '和孩子聊一聊这次数学活动', description: conversation.instructions }
  }
  const adult = adults.find(value => value.form_id === toolId)
  if (adult) return { bank: 'adult' as const, fields: adult.fields, title: adultTitles[toolId], description: null }
  throw new Error('MATH_SUPPORT_FORM_SCOPE_MISMATCH')
}

/** Draft runtime projection. The assignment service still has to admit the exact source version. */
export function buildMathSupportFormSlot(input: { toolId: string; slotKey: string; band: MathSupportBand; position: number }) {
  const { toolId, slotKey, band, position } = input
  const tool = getMathSupportTool(toolId)
  const material = selectForm(toolId, band)
  const fields = material.fields.map(field => questionFor(field, band))
  const items: CompositeFormSectionItem[] = fields.map(({ question }, index) => ({
    id: slotKey + ':' + question.itemKey,
    formType: question.type,
    formLabel: question.prompt,
    required: question.required,
    placeholder: null,
    formOptions: question.options.map(option => ({ value: option.optionKey, label: option.label })),
    formDefinition: question, formPolicy,
    contextKey: null, position: index, formSectionPosition: index,
  }))
  validateTypedCompositeSectionDefinition(items)
  const section: CompositeSection = {
    id: slotKey, title: material.title, description: material.description, position, contextSection: false, items,
  }
  const slot: CompositePublicationFormSectionSlot = {
    slotKey, unitType: 'FORM_SECTION', sectionId: section.id, title: material.title, description: material.description,
    required: items.some(item => item.required), position, contextSection: false,
    definitionHash: compositeFormSectionDefinitionHash(section), section,
  }
  const identity = {
    toolKey: toolId, contentVersion: tool.contentVersion!, band, locale: 'zh-CN',
    materialHash: canonicalHash({ bank: formBankHashes[material.bank], toolId, band }), definitionHash: slot.definitionHash,
  }
  return retainImmutableCanonicalValue({ slot, identity, fields })
}

type FrozenForm = ReturnType<typeof buildMathSupportFormSlot>

export function normalizeMathSupportForm(
  frozen: FrozenForm, answers: Map<string, { value: TypedFormValue; otherText?: string }>,
) {
  const { items } = frozen.slot.section
  const itemIds = new Set(items.map(item => item.id))
  if (Array.from(answers.keys()).some(key => !itemIds.has(key))) throw new Error('MATH_SUPPORT_FORM_FIELD_MISMATCH')
  const result = normalizeTypedCompositeSection(items, answers)
  return Object.fromEntries(frozen.fields.map(({ sourceId, sourceOptionIds }, index) => {
    const { normalizedValue, state, otherText } = result.get(items[index].id)!
    const value = Array.isArray(normalizedValue) ? normalizedValue.map(option => sourceOptionIds[option]) :
      typeof normalizedValue === 'string' && Object.prototype.hasOwnProperty.call(sourceOptionIds, normalizedValue) ?
        sourceOptionIds[normalizedValue] : normalizedValue
    return [sourceId, { value, state, ...(otherText !== undefined ? { otherText } : {}) }]
  }))
}

/** Opportunity facts affect only the respondent's source in this period. They never determine pupil eligibility. */
export function mathSupportAdultOpportunity(
  toolKey: string, facts: ReturnType<typeof normalizeMathSupportForm>,
): 'SKIPPED_NO_OPPORTUNITY' | 'CONTEXT_LIMITED' | 'OBSERVED' | 'UNCONFIRMED' {
  if (toolKey === 'math_teacher_class_context') {
    const lessons = facts.recent_math_lessons?.value
    const duration = facts.teaching_duration?.value
    if (typeof lessons !== 'number' || typeof duration !== 'string') return 'UNCONFIRMED'
    if (lessons === 0) return 'SKIPPED_NO_OPPORTUNITY'
    return duration === 'UNDER_2W' ? 'CONTEXT_LIMITED' : 'OBSERVED'
  }
  if (toolKey !== 'math_parent_context' && toolKey !== 'math_teacher_student_context') throw new Error('MATH_SUPPORT_FORM_SCOPE_MISMATCH')
  const occasions = facts.observed_math_occasions?.value
  if (occasions === 'ZERO') return 'SKIPPED_NO_OPPORTUNITY'
  if (occasions === 'ONE') return 'CONTEXT_LIMITED'
  return occasions === 'TWO_TO_FOUR' || occasions === 'FIVE_PLUS' ? 'OBSERVED' : 'UNCONFIRMED'
}
