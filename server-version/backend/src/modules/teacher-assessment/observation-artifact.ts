import { z } from 'zod'
import { StudyCommandError } from './study-service'

const field = z.object({ fieldId: z.string().min(1), text: z.string().max(2000) }).strict()
export const evidenceCreate = z.object({
  itemId: z.string().min(1),
  sourceType: z.enum(['INTERVIEW_LOG','MICROTEACH_LOG','PRACTICE_SELF','PRACTICE_MENTOR','PRACTICE_OBSERVER']),
  observationUnitId: z.uuid().transform(id => id.toLowerCase()),
  observedAt: z.iso.datetime({ offset: true }),
  durationMinutes: z.number().min(0).max(240),
  fields: z.array(field).min(1).max(24),
  expectedRevision: z.number().int().nonnegative(),
}).strict()
export const evidenceSeal = z.object({
  expectedRevision: z.number().int().positive(), faithfulAndDeidentified: z.literal(true),
}).strict()
export const observationPayload = evidenceCreate.pick({ observedAt: true, durationMinutes: true, fields: true }).strict()
export type ObservationPayload = z.infer<typeof observationPayload>

const dimensionFields = ['opportunityStatus','evidenceText','proposedAnchor','nextStep'] as const
const statuses = ['OBSERVABLE','NOT_OBSERVABLE','INSUFFICIENT_EVIDENCE']
const invalid = (message: string): never => { throw new StudyCommandError(422,'INVALID_INPUT',message) }

// The v1 envelope carries a flat array. Qualifying field IDs with the frozen dimension
// keeps each opportunity and its proposed anchor together while preserving the exact authored text.
export function observationFormFields<T extends {dimensionId:string}>(rubric:T[]) {
  return {contextFields:['lessonPseudonym','context'],dimensions:rubric.map(d=>({...d,fields:{
    opportunityStatus:d.dimensionId+'.opportunityStatus',evidenceText:d.dimensionId+'.evidenceText',
    proposedAnchor:d.dimensionId+'.proposedAnchor',nextStep:d.dimensionId+'.nextStep',
  }}))}
}

export function validateObservationFields(payload: ObservationPayload, dimensionIds: string[], seal: boolean) {
  const allowed = new Set(['context', 'lessonPseudonym',
    ...dimensionIds.flatMap(id => dimensionFields.map(key => id + '.' + key))])
  const fields = new Map(payload.fields.map(f => [f.fieldId, f.text]))
  if (fields.size !== payload.fields.length || [...fields.keys()].some(key => !allowed.has(key))) {
    invalid('观察字段重复或不属于本次冻结量规')
  }
  if (seal && (!fields.get('context')?.trim() || !fields.get('lessonPseudonym')?.trim())) {
    invalid('封存前请填写课堂化名及观察情境')
  }
  for (const id of dimensionIds) {
    const status = fields.get(id + '.opportunityStatus')
    const rating = fields.get(id + '.proposedAnchor')
    if ((status && !statuses.includes(status)) || (rating && !/^[0-3]$/.test(rating))) {
      invalid('观察机会或量规锚点不合法')
    }
    if (status && status !== 'OBSERVABLE' && rating) invalid('未观察到的维度不能填写分数')
    if (!seal) continue
    if (!status || (status === 'OBSERVABLE' && (!rating || !fields.get(id + '.evidenceText')?.trim()))) {
      invalid('封存前请核对每维观察机会、可见证据及锚点')
    }
  }
}
