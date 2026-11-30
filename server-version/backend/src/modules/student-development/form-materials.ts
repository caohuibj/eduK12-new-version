import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../assessment-runtime/canonical'
import { parseAnswerMap } from '../assessment-core/form/answers'
import { formDraftSchema, formQuestionSchema, validateFormDefinition, type FormQuestion } from '../assessment-core/form/definition'
import { normalizeFormAnswers } from '../assessment-core/form/runtime'
import { formTemplateContentSchema, formTemplateReportSchema, prepareFormRelease } from '../form/release'
import { selectStudentDevelopmentPlan, StudentDevelopmentError, type StudentDevelopmentSelection } from './plans'
import source from './materials/forms.json'

const fieldSchema = z.tuple([z.string(), z.enum(['enum', 'multi', 'text', 'int', 'date', 'opaque']), z.string()])
const material = z.object({
  toolKey: z.string(), title: z.string(), informant: z.string(),
  fields: z.array(fieldSchema), note: z.string().optional(),
}).strict()
const forms = new Map(z.array(material).length(6).parse(source.forms).map(form => [form.toolKey, form]))
const version = '1.0.0'
const fieldLabels: Record<string, string> = {
  grade: '年级', subject: '学科', language: '作答语言', accommodation: '便利安排',
  priorExposure: '此前接触情况', sleepToday: '今天的睡眠感受', device: '设备', reasonStop: '停止原因',
  interestDomains: '感兴趣的领域', challengeOpportunity: '接触挑战任务的机会', priorEnrichment: '已有拓展机会',
  preferredProject: '想做的项目', neededSupport: '需要的支持', domain: '观察领域', observedAt: '观察日期',
  context: '观察情境', behavior: '观察到的行为', opportunity: '观察机会', artifactRef: '作品材料',
  supportProvided: '已提供的支持', activity: '学习活动', plannedMinutes: '计划用时（分钟）',
  actualMinutes: '实际用时（分钟）', strategy: '学习策略', difficulty: '难度感受', nextStep: '下一步',
  contactPreference: '联系意愿', impactLearning: '对学习的影响', impactDaily: '对日常生活的影响',
  preferredSupport: '希望得到的支持', evidenceIds: '证据记录', interpretation: '研判记录',
  action: '支持行动', owner: '负责人', dueAt: '到期日期', followUp: '跟进记录', status: '工作状态',
}

type AuthorizedChoices = Readonly<Record<string, readonly { id: string; label: string }[]>>
type Field = z.infer<typeof fieldSchema>

function prepareField([field, kind, spec]: Field, authorized: AuthorizedChoices) {
  const itemKey = field.replace(/[A-Z]/g, letter => '_' + letter.toLowerCase())
  const base = { itemKey, prompt: fieldLabels[field], required: false, options: [], rows: [] }
  const values: Record<string, string> = {}
  let question: FormQuestion
  const authorityBound = kind === 'opaque' || spec === 'opaque validated IDs'
  if (authorityBound || kind === 'enum' || kind === 'multi') {
    const candidates = authorityBound ? authorized[field] ?? []
      : spec.split('|').map(value => ({ id: value, label: value }))
    if (authorityBound && !candidates.length) return { field, itemKey, question: null, values }
    const options = candidates.map((choice, index) => {
      const optionKey = 'option_' + (index + 1)
      if (!choice.id || Object.values(values).includes(choice.id)) throw new StudentDevelopmentError('REFERENCE_MISMATCH')
      values[optionKey] = choice.id
      return { optionKey, label: choice.label }
    })
    const onlyOneAuthorized = authorityBound && options.length === 1
    if (onlyOneAuthorized) options.push({ optionKey: 'option_none', label: '暂不选择' })
    question = formQuestionSchema.parse({
      ...base, type: kind === 'multi' ? 'MULTIPLE' : 'SINGLE', options,
      ...(onlyOneAuthorized && kind === 'multi' ? { exclusiveOptionKeys: ['option_none'] } : {}),
    })
  } else if (kind === 'text') {
    const maxLength = Number(/^max(\d+)$/.exec(spec)?.[1])
    question = formQuestionSchema.parse({ ...base, type: maxLength > 300 ? 'LONG_TEXT' : 'SHORT_TEXT', maxLength })
  } else if (kind === 'int') {
    const bounds = /^(\d+)\.\.(\d+)$/.exec(spec)
    question = formQuestionSchema.parse({ ...base, type: 'NUMBER', integerOnly: true,
      min: Number(bounds?.[1]), max: Number(bounds?.[2]) })
  } else {
    if (spec !== 'ISO8601') throw new StudentDevelopmentError('REFERENCE_MISMATCH')
    question = formQuestionSchema.parse({ ...base, type: 'DATE' })
  }
  return { field, itemKey, question, values }
}

/** Reference choices are supplied by a School adapter after checking the exact case and relationship. */
export function studentDevelopmentFormDraft(toolKey: string, scope: StudentDevelopmentSelection, authorized: AuthorizedChoices = {}) {
  const form = forms.get(toolKey)
  const { slots } = selectStudentDevelopmentPlan(scope)
  if (!form || !slots.some(slot => slot.family === 'FORM_SECTION' && slot.logicalTool === toolKey))
    throw new StudentDevelopmentError('REFERENCE_MISMATCH')
  const fields = form.fields.map(field => prepareField(field, authorized))
  const definition = formDraftSchema.parse({
    schemaVersion: 2,
    pages: [{ pageKey: 'student_development', title: form.title, questions: fields.flatMap(field => field.question ? [field.question] : []) }],
  })
  const fixedFields = form.fields.map(field => prepareField(field, {}))
  const fixedDefinition = formDraftSchema.parse({ schemaVersion: 2, pages: [{ ...definition.pages[0],
    questions: fixedFields.flatMap(field => field.question ? [field.question] : []) }] })
  const axes = { schemaVersion: 1, policyVersion: version, unknownAudience: 'DENY', audiences: {} }
  const content = formTemplateContentSchema.parse({
    schemaVersion: 1, toolKey, version, title: form.title, definition: fixedDefinition, dataCeiling: axes,
    statement: form.note ?? form.title, reference: { status: 'DRAFT_PILOT', informant: form.informant },
  })
  const contentHash = canonicalHash({ ...content, nativeSource: form })
  const report = formTemplateReportSchema.parse({
    schemaVersion: 1, toolKey, version, contentVersion: version, contentHash,
    reportVisibility: axes,
    template: { title: '填写回执', blocks: [{ type: 'TEXT', text: '已记录填写情况。表单不产生分数。' }], limitations: [] },
  })
  const reportHash = canonicalHash(report)
  const release = prepareFormRelease(content, report, contentHash, reportHash)
  const checked = validateFormDefinition(definition, { forPreview: true })
  if (!checked.definition || checked.issues.length) throw new StudentDevelopmentError('REFERENCE_MISMATCH')
  const definitionHash = canonicalHash({ definition: checked.definition, selectedIds: fields.map(field => field.values) })
  const identity = { family: 'FORM_SECTION' as const, toolKey, contentVersion: version, reportVersion: version,
    digest: canonicalHash({ contentHash, reportHash }) }
  return retainImmutableCanonicalValue({
    state: 'DRAFT_PILOT' as const, releaseState: 'HOLD' as const, identity, fields, report,
    definition: checked.definition, definitionHash, provenance: release.provenance,
  })
}

export function normalizeStudentDevelopmentForm(
  frozen: ReturnType<typeof studentDevelopmentFormDraft>, answers: Record<string, unknown>,
) {
  const result = normalizeFormAnswers(frozen.definition, parseAnswerMap(answers, 'answers'))
  const answersByField = Object.fromEntries(frozen.fields.map(({ field, itemKey, values }) => {
    const value = result.rawAnswers[itemKey]
    const mapped = Array.isArray(value) ? (value.includes('option_none') ? null : value.map(option => values[String(option)])) :
      value === 'option_none' ? null :
        typeof value === 'string' && Object.prototype.hasOwnProperty.call(values, value) ? values[value] : value
    return [field, mapped ?? null]
  }))
  return { answersByField, missing: result.missing }
}

/** S1 records only a synthetic rehearsal result. Delivery is the S5 independent command. */
export function previewStudentDevelopmentContact(
  frozen: ReturnType<typeof studentDevelopmentFormDraft>, answers: Record<string, unknown>, isolatedSynthetic: boolean,
) {
  if (!isolatedSynthetic || frozen.identity.toolKey !== 'stu_support_request_v1')
    throw new StudentDevelopmentError('PILOT_ONLY')
  const { answersByField } = normalizeStudentDevelopmentForm(frozen, answers)
  return { explicitContactRequested: answersByField.contactPreference === '希望学校心理老师联系我' }
}
