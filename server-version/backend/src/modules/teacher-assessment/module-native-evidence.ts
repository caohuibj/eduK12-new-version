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
import { StudyCommandError } from './study-service'

export const moduleSubmitInput=z.object({
  nativeFinal:teacherSituationalFinalSubmitSchema.extend({submissionId:z.uuid().transform(id=>id.toLowerCase())}),
  expectedModuleRevision:z.number().int().positive(),
}).strict()
export type NativeFinal=z.infer<typeof moduleSubmitInput>['nativeFinal']
export const inconsistentFinal=():never=>{throw new StudyCommandError(409,'NATIVE_FINAL_CONFLICT','提交与本模块已确认的原生记录不一致')}

type DraftIdentity=Pick<TeacherNativeDraft,'moduleId'|'childId'|'definitionHash'|'epoch'|'acknowledgedAt'|'entryResponse'>

export function beginTeacherCapture(moduleId:string,draft:DraftIdentity,snapshot:Pick<FrozenSituationalRuntimeSnapshotV1,'definitionHash'|'definition'>,input:Pick<NativeFinal,'definitionHash'|'attemptEpoch'>,choices:SituationalResponse[]=[]) {
  if (snapshot.definitionHash!==draft.definitionHash || input.definitionHash!==draft.definitionHash ||
      draft.moduleId!==moduleId || input.attemptEpoch!==draft.epoch) return inconsistentFinal()
  const entry=draft.moduleId+'-ENTRY'
  const ack={sceneKey:entry,channelKey:instructionChannel,responseValue:draft.entryResponse,responseRevision:1}
  const histories=situationalResponseHistoryIdentities(snapshot.definition,[ack,...choices])
  const assignment=deriveSituationalAssignment(snapshot.definition,draft.childId,snapshot.definitionHash)
  const capture:SituationalResearchCapture={captureVersion:'situational-capture-v1',definitionHash:snapshot.definitionHash,
    assignmentIdentity:assignment.assignmentIdentity,events:[],unansweredReasons:[]}
  const responses:SituationalResponse[]=[]
  const relative=(at:string)=>Date.parse(at)-Date.parse(draft.acknowledgedAt)
  const history=(node:string)=>histories.get(node)??inconsistentFinal()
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
  return {capture,responses,expose,commit,stageEvent,history,relative}
}

export function reconcileTeacherFinal(input:NativeFinal,{capture,responses}:ReturnType<typeof beginTeacherCapture>) {
  if (input.researchCapture && canonicalHash(input.researchCapture)!==canonicalHash(capture)) return inconsistentFinal()
  if (input.responses.length!==responses.length) return inconsistentFinal()
  const expected=new Map(responses.map(r=>[r.sceneKey+':'+r.channelKey,r]))
  for (const provided of input.responses) {
    const key=provided.sceneKey+':'+provided.channelKey, actual=expected.get(key)
    if (!actual || (Object.keys(provided) as (keyof SituationalResponse)[]).some(k=>provided[k]!==actual[k])) return inconsistentFinal()
    expected.delete(key)
  }
  return {...input,responses,researchCapture:capture}
}
