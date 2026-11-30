import { z } from 'zod'
import { decryptUnifiedRuntimePayload } from '../assessment-runtime/security'
import { teacherApiPath } from './api-path'
import type { TeacherNativeChild } from './native-host'
import type { loadTeacherBank } from './release.manifest'
import { StudyCommandError } from './study-service'

type Bank=ReturnType<typeof loadTeacherBank>
export type NativeStoryboard={boards:Bank['storyboards'];assets:NonNullable<Bank['storyboardAssets']>}
const mode=z.enum(['STORYBOARD_SVG','ACCESSIBLE_TEXT'])
const nodeKey=z.string().min(1).max(128),at=z.iso.datetime()
const assetFailure=z.object({eventRef:z.uuid(),source:z.literal('SERVER_ASSET_CHECK'),causeCode:z.enum(['READ_ERROR','DIGEST_MISMATCH']),frameId:nodeKey,at}).strict()
export type VerifiedAssetFailure=z.infer<typeof assetFailure>
const fields=z.record(z.string(),z.string().max(2000))
const boardDraftSchema=z.object({version:z.literal(2),moduleId:z.literal('B-OBS'),childId:z.uuid(),definitionHash:z.string().regex(/^[0-9a-f]{64}$/),
  epoch:z.number().int().positive(),acknowledgedAt:at,entryResponse:z.literal('ACKNOWLEDGED'),index:z.number().int().min(0).max(6),
  items:z.record(nodeKey,z.object({presentedAt:at,renderMode:mode,fields,confirmedAt:at.optional(),skippedFields:z.array(nodeKey).max(4),technicalFields:z.array(nodeKey).max(4).optional(),assetFailure:assetFailure.optional(),
    views:z.array(z.object({frameId:nodeKey.nullable(),renderMode:mode,firstAt:at,lastAt:at,count:z.number().int().positive()}).strict()).max(10)}).strict())}).strict()
export type StoryboardDraft=z.infer<typeof boardDraftSchema>
const base=z.object({revision:z.number().int().positive(),nodeKey})
export const storyboardInput=z.discriminatedUnion('action',[
  base.extend({action:z.literal('PRESENTED'),renderMode:mode}).strict(),
  base.extend({action:z.literal('VIEW_FRAME'),frameId:nodeKey}).strict(),
  base.extend({action:z.literal('WRITE_FIELD'),fieldId:nodeKey,text:z.string().max(2000)}).strict(),
  base.extend({action:z.literal('CONTINUE'),skippedFieldIds:z.array(nodeKey).max(4).default([])}).strict(),
  base.extend({action:z.literal('SKIP')}).strict(),
  base.extend({action:z.literal('CONFIRM_ASSET_FAILURE'),frameId:nodeKey}).strict(),
])
const conflict=(code:string,message:string):never=>{throw new StudyCommandError(409,code,message)}
export function readStoryboardDraft(child:TeacherNativeChild & {teacherDraftCipher:string|null}) {
  if (!child.teacherDraftCipher) return conflict('NATIVE_DRAFT_UNAVAILABLE','当前模块没有原生草稿')
  const draft=boardDraftSchema.parse(decryptUnifiedRuntimePayload(child.teacherDraftCipher))
  if (draft.childId!==child.id || draft.moduleId!==child.teacherModuleId || draft.definitionHash!==child.definitionHash || draft.epoch!==child.attemptEpoch)
    return conflict('NATIVE_BINDING_CONFLICT','草稿与原生作答不一致')
  return draft
}
export function storyboardItem(source:NativeStoryboard,draft:StoryboardDraft,parentId:string) {
  const board=source.boards[draft.index]
  if (!board && draft.index!==source.boards.length) return conflict('NATIVE_DRAFT_UNAVAILABLE','观察案例不可用')
  const itemId=board?.itemId??'B-OBS-END'
  const frames=board?.stimulus.frames.map(f=>{
    const describe=(actor:typeof f.teacher & {action?:string})=>[actor.name,`位置（${actor.position.x}，${actor.position.y}）`,actor.action,actor.speech].filter(Boolean).join('，')
    return {frameId:f.frameId,caption:f.caption,accessibleText:[f.caption,describe(f.teacher),...f.students.map(describe)].join('\n'),
      assetUrl:teacherApiPath+'/attempts/'+parentId+'/modules/B-OBS/items/'+itemId+'/frames/'+f.frameId,width:board.stimulus.canvas.width,height:board.stimulus.canvas.height}
  })??[]
  return {itemId,moduleId:'B-OBS',type:board?'FRAME_SEQUENCE_OPEN':'MODULE_END',currentStage:board?'RESPONSE':'END',
    stem:board?.stem??'本模块的课堂观察记录已确认。',stimulusText:board?[board.stimulus.task,board.stimulus.altText].join('\n'):'',
    frames,options:[],confidenceOptions:[],unlockedTeachingText:'',targetSeconds:board?.targetSeconds??0,allowSkip:true as const,
    responseFields:board?.responseFields.map(f=>({fieldId:f.id,prompt:f.prompt,maxUtf16Length:f.maxLength}))??[]}
}
function recordView(item:StoryboardDraft['items'][string],frameId:string|null,time:string) {
  const seen=item.views.find(v=>v.frameId===frameId && v.renderMode===item.renderMode)
  if (seen) {seen.count++;seen.lastAt=time}
  else item.views.push({frameId,renderMode:item.renderMode,firstAt:time,lastAt:time,count:1})
}
export function advanceStoryboardDraft(source:NativeStoryboard,draft:StoryboardDraft,input:z.infer<typeof storyboardInput>,time:string,verifiedFailure?:VerifiedAssetFailure) {
  const board=source.boards[draft.index]
  if (!board || input.nodeKey!==board.itemId) return conflict('STAGE_LOCKED','只可操作当前观察案例')
  const saved=draft.items[board.itemId]
  if (input.action==='PRESENTED') {
    if (saved) saved.renderMode=input.renderMode
    else draft.items[board.itemId]={presentedAt:time,renderMode:input.renderMode,fields:{},skippedFields:[],views:[]}
    recordView(draft.items[board.itemId],null,time)
  } else {
    if (!saved) return conflict('EXPOSURE_REQUIRED','请先确认本案例实际展示的模式')
    if (input.action==='VIEW_FRAME') {
      if (!board.stimulus.frames.some(f=>f.frameId===input.frameId)) return conflict('FRAME_UNAVAILABLE','当前案例没有此帧')
      recordView(saved,input.frameId,time)
    } else if (input.action==='WRITE_FIELD') {
      const field=board.responseFields.find(f=>f.id===input.fieldId)
      if (!field || input.text.length>field.maxLength) throw new StudyCommandError(422,'INVALID_FIELD','字段或文字长度不符合当前案例')
      saved.fields[field.id]=input.text
    } else {
      const missing=board.responseFields.filter(f=>!saved.fields[f.id]?.trim()).map(f=>f.id)
      if (input.action==='CONFIRM_ASSET_FAILURE') {
        if (!verifiedFailure || saved.renderMode!=='STORYBOARD_SVG' || verifiedFailure.frameId!==input.frameId || verifiedFailure.at!==time)
          return conflict('TECHNICAL_EVIDENCE_REQUIRED','需要当前图稿的服务端故障记录')
        saved.assetFailure=verifiedFailure
        saved.technicalFields=missing
      } else if (input.action==='SKIP') {saved.fields={};saved.skippedFields=board.responseFields.map(f=>f.id)}
      else {
        if (missing.length!==input.skippedFieldIds.length || missing.some(id=>!input.skippedFieldIds.includes(id)))
          return conflict('BLANK_FIELDS_UNCONFIRMED','请确认要跳过的空白字段')
        saved.skippedFields=missing
      }
      saved.confirmedAt=time
      draft.index++
    }
  }
}
