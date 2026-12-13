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
  return {...module,moduleId:'A-REFLECTION' as const,items:ordered,entryGuidance}
}
export type NativeReflection = ReturnType<typeof compileReflection>

const resourceItem=z.object({
  itemId:key,construct:key,type:z.literal('SELF_REPORT_ORDINAL'),maxScore:z.null(),key:z.null(),
  options:z.array(z.object({optionId:key,rawValue:z.number().int().min(1).max(5)})).length(5),
  nonScoreOptions:z.array(z.object({optionId:z.enum(['NOT_APPLICABLE','PREFER_NOT_TO_SAY'])})).length(2),
})
export function compileResources(module:ReturnType<typeof compileEvidenceModule>,items:unknown[]) {
  const ordered=z.array(resourceItem).length(12).parse(items).map(item=>{
    const options=[...item.options,...item.nonScoreOptions.map(o=>({...o,rawValue:null}))]
    if (new Set(item.options.map(o=>o.rawValue)).size!==5 || new Set(options.map(o=>o.optionId)).size!==7)
      throw new Error('Invalid resource self-report options')
    return {itemId:item.itemId,construct:item.construct,options}
  })
  return {...module,moduleId:'C-RESOURCES' as const,items:ordered,entryGuidance:'共 12 项，预计 4 分钟。可以暂停、跳过，或选择不适用或不愿回答。'}
}
export type NativeResources=ReturnType<typeof compileResources>
export type NativeSelfReport=NativeReflection|NativeResources
