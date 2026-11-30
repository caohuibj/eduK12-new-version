import { z } from 'zod'
import { acknowledged, instructionChannel } from './bank.compiler'
import { projectStoryboard } from './storyboard'

const text = z.string().min(1)
const id = text.regex(/^[A-Za-z0-9_-]+$/)
const limit = z.number().int().min(1).max(2000)
const option = z.object({ optionId: id, text })
const header = z.object({ itemId: id, moduleId: id, type: text, stem: text, targetSeconds: z.number().int().positive() })
const writtenField = z.object({ id, prompt: text, maxLength: limit })
const createDraft = z.object({ prompt: text, fields: z.array(z.object({ id, maxLength: limit })).min(1) })
const feedback = z.object({ stageId: z.literal('FEEDBACK'), text, continueLabel: text.optional() })
const createItem = header.extend({ stimulus: text, stages: z.tuple([
  createDraft.extend({ stageId: z.literal('INITIAL') }), feedback, createDraft.extend({ stageId: z.literal('REVISION') }),
]) })
const revisionItem = header.extend({ stimulus: text, stages: z.tuple([
  z.object({ stageId: z.literal('INITIAL'), prompt: text, responseMaxCharacters: limit }), feedback,
  z.object({ stageId: z.literal('REVISED'), prompt: text, responseFields: z.array(z.object({ fieldId: id, prompt: text, maxCharacters: limit })).min(1) }),
  z.object({ stageId: z.literal('RATIONALE'), prompt: text, responseMaxCharacters: limit }),
]) })

type Field = { fieldId: string; prompt: string; targetSeconds?: number; requireAnswerOrReason?: true } & (
  { type: 'TEXT'; maxLength: number } |
  { type: 'CHOICE'; options: { optionId: string; text: string; nonanswerReason?: 'DECLINED' }[]; required?: true }
)
export type EvidenceStage = {
  nodeKey: string; itemId: string; stageId: string; stem: string; itemStem?: string; itemTargetSeconds: number
  stimulus?: string | ReturnType<typeof projectStoryboard>['stimulus'] | { audience: string; material: string; optionalDrawing: string }
  responseFields: Field[]
}

function ackField(fieldId: string, prompt: string): Field {
  return { fieldId, prompt, type: 'CHOICE', required: true, options: [
    { optionId: acknowledged, text: prompt }, { optionId: 'DECLINED', text: '稍后继续', nonanswerReason: 'DECLINED' },
  ] }
}

export function instructionStage(moduleId: string, title: string): EvidenceStage {
  return { nodeKey: moduleId + '-ENTRY', itemId: moduleId, stageId: 'ENTRY', stem: title, itemTargetSeconds: 0,
    responseFields: [ackField(instructionChannel, '我已理解，开始本模块')] }
}
function textField(fieldId: string, prompt: string, maxLength: number): Field {
  return { fieldId, prompt, type: 'TEXT', maxLength }
}

export function evidenceStages(value: unknown): EvidenceStage[] {
  const item = header.parse(value)
  const stage = (stageId: string, stem: string, stimulus: EvidenceStage['stimulus'], responseFields: Field[]): EvidenceStage => ({
    nodeKey: item.itemId + '-' + stageId, itemId: item.itemId, stageId, stem,
    ...(stem !== item.stem ? { itemStem: item.stem } : {}), ...(stimulus === undefined ? {} : { stimulus }),
    itemTargetSeconds: item.targetSeconds, responseFields,
  })
  const feedbackStage = (f: z.infer<typeof feedback>) => stage(f.stageId, f.text, undefined, [ackField('feedback_confirm', f.continueLabel ?? '我已阅读反馈，开始修订')])
  switch (item.type) {
    case 'SELF_RATING':
    case 'SELF_REPORT_ORDINAL': {
      const self = header.extend({ stimulus: text.optional(), options: z.array(option).min(2), nonScoreOptions: z.array(option).default([]) }).parse(value)
      return [stage('RESPONSE', self.stem, self.stimulus, [{ type: 'CHOICE', fieldId: 'answer', prompt: self.stem, options: [...self.options, ...self.nonScoreOptions] }])]
    }
    case 'FRAME_SEQUENCE_OPEN': {
      const s = projectStoryboard(value)
      return [stage('RESPONSE', s.stem, s.stimulus, s.responseFields.map(f => textField(f.id, f.prompt, f.maxLength)))]
    }
    case 'EXPLANATION_OPEN': {
      const s = header.extend({ stimulus: z.object({ audience: text, material: text, optionalDrawing: text }), responseFields: z.array(writtenField).min(1) }).parse(value)
      return [stage('RESPONSE', s.stem, s.stimulus, s.responseFields.map(f => textField(f.id, f.prompt, f.maxLength)))]
    }
    case 'CREATE_REVISE_OPEN': {
      const { stimulus, stages: [initial, f, revision] } = createItem.parse(value)
      const work = (s: typeof initial | typeof revision) => stage(s.stageId, s.prompt, stimulus, s.fields.map(field => textField(field.id, s.prompt, field.maxLength)))
      return [work(initial), feedbackStage(f), work(revision)]
    }
    case 'MULTISTAGE_CONSTRUCTED_RESPONSE': {
      const { stimulus, stages: [initial, f, revised, rationale] } = revisionItem.parse(value)
      const work = (s: typeof initial | typeof rationale) => stage(s.stageId, s.prompt, stimulus, [textField('text', s.prompt, s.responseMaxCharacters)])
      return [work(initial), feedbackStage(f), stage(revised.stageId, revised.prompt, stimulus,
        revised.responseFields.map(field => textField(field.fieldId, field.prompt, field.maxCharacters))), work(rationale)]
    }
    default: throw new Error('Unsupported participant evidence type: ' + item.type)
  }
}
