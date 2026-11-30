import { z } from 'zod'
import type { compileEvidenceModule } from './evidence-module'

const key=z.string().min(1).max(128)
const itemSchema = z.object({
  itemId:key, construct:z.string().min(1), type:z.literal('SELF_RATING'), key:z.object({kind:z.literal('NO_CORRECT_ANSWER_NO_TOTAL')}).strict(), maxScore:z.null(),
  options:z.array(z.object({optionId:key,value:z.number().int().min(1).max(5)})).length(5),
  feedback:z.object({reflection:z.string().min(1)}), reportPolicy:z.literal('DISPLAY_SELF_SELECTED_TOPICS_ONLY'),
})

export function compileReflection(module:ReturnType<typeof compileEvidenceModule>,items:unknown[],spec:string) {
  const ordered = z.array(itemSchema).length(8).parse(items)
  for (const item of ordered) {
    if (new Set(item.options.map(o=>o.value)).size!==5) throw new Error('Invalid self-report response positions')
  }
  const entryGuidance=/^### 3\.5 [^\n]+\n+引导：“([^”]+)”/m.exec(spec)?.[1]
  if (!entryGuidance) throw new Error('Missing frozen reflection entry guidance')
  return {...module,items:ordered,entryGuidance}
}
export type NativeReflection = ReturnType<typeof compileReflection>
