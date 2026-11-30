import { z } from 'zod'
import type { compileEvidenceModule } from './evidence-module'

const key=z.string().min(1).max(128)
const itemSchema = z.object({
  itemId:key, construct:z.string().min(1), type:z.literal('SELF_RATING'), key:z.object({kind:z.literal('NO_CORRECT_ANSWER_NO_TOTAL')}).strict(), maxScore:z.null(),
  options:z.array(z.object({optionId:key,value:z.number().int().min(1).max(5)})).length(5),
  feedback:z.object({reflection:z.string().min(1)}), reportPolicy:z.literal('DISPLAY_SELF_SELECTED_TOPICS_ONLY'),
})

export function compileReflection(module:ReturnType<typeof compileEvidenceModule>,items:unknown[]) {
  const ordered = z.array(itemSchema).length(8).parse(items)
  for (const item of ordered) {
    if (new Set(item.options.map(o=>o.value)).size!==5) throw new Error('Invalid self-report response positions')
  }
  return {...module,items:ordered}
}
export type NativeReflection = ReturnType<typeof compileReflection>
