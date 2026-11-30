import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import type { FrozenSituationalRuntimeSnapshotV1 } from '../assessment-runtime/situational-runtime-snapshot'
import { deriveSituationalAssignment } from '../situational/situation-assignment'
import { situationalResponseHistoryIdentities } from '../situational/situation-research-capture'
import type { SituationalResponse } from '../situational/situation-scoring'
import type { SituationalResearchCapture } from '../situational/situation-scientific-contract'
import { teacherSituationalFinalSubmitSchema } from '../situational/situational-final-submit.schema'
import { instructionChannel } from './bank.compiler'
import type { TeacherNativeDraft } from './native-host'
import type { FixedChoiceModule } from './release.manifest'
import { StudyCommandError } from './study-service'

export const moduleSubmitInput=z.object({
  nativeFinal:teacherSituationalFinalSubmitSchema.extend({submissionId:z.uuid().transform(id=>id.toLowerCase())}),
  expectedModuleRevision:z.number().int().positive(),
}).strict()
type Final=z.infer<typeof moduleSubmitInput>['nativeFinal']
const mismatch=():never=>{throw new StudyCommandError(409,'NATIVE_FINAL_CONFLICT','提交与本模块已确认的原生记录不一致')}

// A and C freeze each item when the participant leaves it. Use the encrypted native draft for its evidence.
export function lockedChoiceFormFinal(module:FixedChoiceModule,draft:TeacherNativeDraft,snapshot:FrozenSituationalRuntimeSnapshotV1,input:Final) {
  if (module.scenario!=='C' && module.scenario!=='A') throw new StudyCommandError(409,'NATIVE_SUBMISSION_PENDING','本模块尚未接入原生交卷')
  if (draft.index!==module.items.length) throw new StudyCommandError(409,'MODULES_PENDING','请先完成当前题目或明确跳过')
  if (snapshot.definitionHash!==draft.definitionHash || input.definitionHash!==draft.definitionHash ||
      draft.moduleId!==module.moduleId || input.attemptEpoch!==draft.epoch) return mismatch()
  const entry=draft.moduleId+'-ENTRY'
  const ack={sceneKey:entry,channelKey:instructionChannel,responseValue:draft.entryResponse,responseRevision:1}
  // Staged A items bind the next exposure to every preceding confirmed choice.
  const choices=module.items.flatMap(item=>{
    const answer=draft.items[item.itemId]?.optionId
    return answer?[{sceneKey:item.itemId,channelKey:'answer',responseValue:answer,responseRevision:1}]:[]
  })
  const histories=situationalResponseHistoryIdentities(snapshot.definition,[ack,...choices])
  const assignment=deriveSituationalAssignment(snapshot.definition,draft.childId,snapshot.definitionHash)
  const capture:SituationalResearchCapture={captureVersion:'situational-capture-v1',definitionHash:snapshot.definitionHash,
    assignmentIdentity:assignment.assignmentIdentity,events:[],unansweredReasons:[]}
  const explicitSkips=new Set(draft.history.filter(e=>e.action==='SKIP').map(e=>e.nodeKey))
  const responses:SituationalResponse[]=[]
  const relative=(at:string)=>Date.parse(at)-Date.parse(draft.acknowledgedAt)
  const history=(node:string)=>histories.get(node)??mismatch()
  function expose(nodeKey:string,at:string) {
    capture.events.push({nodeKey,type:'NODE_EXPOSED',historyIdentity:history(nodeKey),relativeTimeMs:relative(at)})
  }
  function stageEvent(nodeKey:string,stageKey:string,type:'STAGE_CONFIRMED'|'PROBE_EXPOSED',at:string) {
    capture.events.push({nodeKey,stageKey,type,relativeTimeMs:relative(at),historyIdentity:history(nodeKey)})
  }
  function commit(nodeKey:string,channelKey:string,responseValue:string,at:string,stageKey?:string) {
    const historyIdentity=history(nodeKey)
    responses.push({sceneKey:nodeKey,channelKey,responseValue,historyIdentity,responseRevision:1,answeredAt:at})
    capture.events.push({nodeKey,channelKey,responseValue,historyIdentity,responseRevision:1,type:'RESPONSE_FIRST_COMMITTED',relativeTimeMs:relative(at),...(stageKey?{stageKey}:{})})
  }
  expose(entry,draft.acknowledgedAt)
  commit(entry,instructionChannel,draft.entryResponse,draft.acknowledgedAt)
  for (const item of module.items) {
    const saved=draft.items[item.itemId]
    if (!saved?.answerConfirmedAt) return mismatch()
    const node=item.itemId, staged=module.scenario==='A' && Boolean(item.confidencePrompt)
    expose(node,saved.presentedAt)
    if (saved.skipped) {
      if (saved.optionId!==null || saved.confidence!==null) return mismatch()
      capture.unansweredReasons!.push({nodeKey:node,channelKey:'answer',reason:'PARTICIPANT_SKIPPED'})
    } else if (saved.optionId) {
      commit(node,'answer',saved.optionId,saved.answerConfirmedAt,staged?'answer':undefined)
    } else return mismatch()
    if (staged) stageEvent(node,'answer','STAGE_CONFIRMED',saved.answerConfirmedAt)
    const offered=item.binary && item.confidencePrompt && saved.optionId && saved.optionId!=='DONT_KNOW'
    if (!offered) {
      if (saved.confidencePresentedAt || saved.confidence!==null) return mismatch()
      continue
    }
    if (!saved.confidencePresentedAt) return mismatch()
    if (staged) stageEvent(node,'confidence','PROBE_EXPOSED',saved.confidencePresentedAt)
    if (saved.confidence!==null) commit(node,'confidence','c'+saved.confidence,saved.updatedAt,staged?'confidence':undefined)
    if (staged && saved.confidence===null && explicitSkips.has(node)) capture.unansweredReasons!.push({nodeKey:node,channelKey:'confidence',reason:'PARTICIPANT_SKIPPED'})
    if (staged) stageEvent(node,'confidence','STAGE_CONFIRMED',saved.updatedAt)
  }
  if (input.researchCapture && canonicalHash(input.researchCapture)!==canonicalHash(capture)) return mismatch()
  if (input.responses.length!==responses.length) return mismatch()
  const expected=new Map(responses.map(r=>[r.sceneKey+':'+r.channelKey,r]))
  for (const provided of input.responses) {
    const key=provided.sceneKey+':'+provided.channelKey, actual=expected.get(key)
    if (!actual || (Object.keys(provided) as (keyof SituationalResponse)[]).some(k=>provided[k]!==actual[k])) return mismatch()
    expected.delete(key)
  }
  return {...input,responses,researchCapture:capture}
}
