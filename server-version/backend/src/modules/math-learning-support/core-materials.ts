import { join } from 'node:path'
import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../assessment-runtime/canonical'
import { readFrozenStudentBank, StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { bandSchema, formSchema, getMathSupportTool, type MathSupportBand } from './catalog'

export const mathCoreMaterialSha256 = '0a38cd50b557a366abe9d21100919031ebedae5b1449aaef74900bba7aca9c95'
export const mathCoreTestType = z.enum(['ml_number_relations', 'ml_representation_model', 'ml_reasoning_evidence'])
const answerKey = z.enum(['A', 'B', 'C'])
const itemSchema = z.object({
  item_id: z.string().min(1),
  prompt: z.string().min(1),
  read_aloud: z.string().min(1),
  options: z.array(z.object({ key: answerKey, text: z.string().min(1) }).strict()).length(3),
  answer_key: answerKey,
  rationale: z.string().min(1),
  facet: z.string().min(1),
  practice: z.boolean(),
  required_exposure: z.array(z.string()).nonempty(),
  stimulus_svg: z.string().nullish(),
  stimulus_alt: z.string().nullish(),
}).superRefine((item, ctx) => {
  if (new Set(item.options.map(option => option.key)).size !== 3
    || new Set(item.options.map(option => option.text)).size !== 3) {
    ctx.addIssue({ code: 'custom', path: ['options'], message: '选项须有三个不同内容及键' })
  }
  if (item.stimulus_svg && !item.stimulus_alt)
    ctx.addIssue({ code: 'custom', path: ['stimulus_alt'], message: '缺少可访问的刺激说明' })
})
const taskSchema = z.object({
  task_id: z.string(), test_type: mathCoreTestType, band: bandSchema, form: formSchema,
  engine_version: z.literal('1.0.0'), scoring_version: z.literal('1.0.0'), report_version: z.literal('1.0.0'),
  config_version: z.string(), presentation_version: z.literal('1.0.0'),
  publication_status: z.literal('DRAFT'), scientific_status: z.literal('PILOT'),
  budget_minutes: z.number().int().positive(), formal_item_count: z.literal(8), practice_item_count: z.literal(2),
  required_exposure: z.array(z.string()).nonempty(),
  practice: z.array(itemSchema).length(2), items: z.array(itemSchema).length(8),
})
const bankSchema = z.object({
  version: z.literal('1.0.0'), forms_equated: z.literal(false), tasks: z.array(taskSchema).length(36),
})
export type MathCoreTask = z.infer<typeof taskSchema>
export type MathCoreItem = z.infer<typeof itemSchema>
export type MathCoreOption = z.infer<typeof answerKey>
let cached: { path: string; tasks: ReadonlyMap<string, MathCoreTask> } | undefined

/** Loads only the exact server-mounted source; no answer keys are distributed with the client bundle. */
export function loadMathCoreBank(directory: string | undefined = process.env.MATH_SUPPORT_PRIVATE_BANK_DIRECTORY) {
  if (!directory) throw new StudentDevelopmentProtocolError('MATERIAL_UNAVAILABLE')
  const path = join(directory, 'math_task_banks.json')
  if (cached?.path === path) return cached.tasks
  const source = readFrozenStudentBank(path, mathCoreMaterialSha256)
  const bank = bankSchema.parse(source)
  const tasks = new Map<string, MathCoreTask>()
  for (const task of bank.tasks) {
    const expected = getMathSupportTool(task.task_id)
    const ids = new Set([...task.practice, ...task.items].map(item => item.item_id))
    if (tasks.has(task.task_id) || ids.size !== 10 || expected.kind !== 'COGNITIVE'
      || expected.band !== task.band || expected.form !== task.form || expected.testType !== task.test_type
      || expected.configVersion !== task.config_version || expected.engineVersion !== task.engine_version
      || expected.scoringVersion !== task.scoring_version || expected.reportVersion !== task.report_version
      || expected.itemCount !== task.formal_item_count || task.practice.some(item => !item.practice)
      || task.items.some(item => item.practice)) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    tasks.set(task.task_id, retainImmutableCanonicalValue(task))
  }
  cached = { path, tasks }
  return cached.tasks
}

export function bindMathCoreTask(taskId: string, materialBand: MathSupportBand, form: 'A' | 'B', bank = loadMathCoreBank()) {
  const task = bank.get(taskId)
  if (!task || task.band !== materialBand || task.form !== form) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  const binding = {
    toolId: taskId, testType: task.test_type, materialBand, form, materialHash: mathCoreMaterialSha256,
    engineVersion: task.engine_version, configVersion: task.config_version,
    reportVersion: task.report_version, scoringVersion: task.scoring_version,
    practice: task.practice.map(item => item.item_id), items: task.items.map(item => item.item_id),
  }
  return { ...binding, bindingHash: canonicalHash(binding) }
}

/** The UI renders any SVG through an image source, separate from executable DOM markup. */
export function projectMathCoreItem(item: MathCoreItem, neutralReadAloud: boolean) {
  return {
    itemId: item.item_id, prompt: item.prompt, choices: item.options,
    ...(neutralReadAloud ? { readAloud: item.read_aloud } : {}),
    ...(item.stimulus_svg ? { stimulusImage: 'data:image/svg+xml;base64,' + Buffer.from(item.stimulus_svg).toString('base64'),
      stimulusAlt: item.stimulus_alt! } : {}),
  }
}
