import { z } from 'zod'
import { bankVersion, gradeMin, itemLimit } from './protocol'
const clock=z.number().finite().nonnegative()
const band=z.enum(['g1-2','g3-4','g5-6'])
export const configSchema=z.object({
  gradeBand:band,minimumGrade:z.number().int(),maximumGrade:z.number().int(),profile:z.enum(['experience','standard','research']),
  windowMs:z.union([z.literal(60000),z.literal(120000)]),totalTrials:z.literal(1),itemLimit:z.literal(96),bankVersion:z.literal(bankVersion),
  report:z.object({reportVersion:z.literal('3.0.0'),referenceMode:z.literal('none')}).strict(),
}).strict().refine(c=>c.minimumGrade===gradeMin[c.gradeBand] && c.maximumGrade===c.minimumGrade+1 && c.windowMs===(c.profile==='experience'?60000:120000),'年级材料或时限不匹配')
const row=z.object({
  itemId:z.string().min(1).max(30),onsetMs:clock,action:z.enum(['answer','skip','unfinished']),actionMs:clock.nullable(),
  digits:z.string().regex(/^[0-9]{1,3}$/).nullable(),invalidInputs:z.number().int().nonnegative().max(1000000),
}).strict()
export const trialSchema=z.object({
  phase:z.literal('test'),gradeBand:band,bankVersion:z.literal(bankVersion),startedAtPerfMs:clock,endedAtPerfMs:clock,
  endReason:z.enum(['deadline','bank_exhausted','window_blur','visibility_lost']),rows:z.array(row).min(1).max(itemLimit),
}).strict()
