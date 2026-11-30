import { deriveSituationalAssignment } from '../src/modules/situational/situation-assignment'
import { situationalResponseHistoryIdentities } from '../src/modules/situational/situation-research-capture'
import type { SituationalRawSubmissionPayloadV1 } from '../src/modules/situational/situational-raw-submission'
import type { SituationalResearchCapture } from '../src/modules/situational/situation-scientific-contract'
import type { compileNewTeacherLearning } from '../src/modules/teacher-assessment/learning-a'
import type { EvidenceStage } from '../src/modules/teacher-assessment/evidence-stages'

// Build native exposure and response history from a simulated administration for offline acceptance.
export function learningCapture(module: Pick<ReturnType<typeof compileNewTeacherLearning>, 'definition' | 'runtime' | 'currentStage'>, attemptId: string,
  choose: (stage: EvidenceStage, field: EvidenceStage['responseFields'][number]) => string | { reason: 'PARTICIPANT_SKIPPED' | 'TECHNICAL_FAILURE' }) {
  const definitionHash = module.runtime.sourceDefinitionHash
  const responses: SituationalRawSubmissionPayloadV1['responses'] = []
  const events: SituationalResearchCapture['events'] = [], unansweredReasons: NonNullable<SituationalResearchCapture['unansweredReasons']> = []
  const visited = new Set<string>()
  let stage
  while ((stage = module.currentStage(events, unansweredReasons)) !== null) {
    if (visited.has(stage.nodeKey) || visited.size >= module.definition.scenes.length) throw new Error('Repeated or invalid native node')
    visited.add(stage.nodeKey)
    const historyIdentity = situationalResponseHistoryIdentities(module.definition, responses).get(stage.nodeKey)!
    const base = { nodeKey: stage.nodeKey, historyIdentity }
    events.push({ ...base, type: 'NODE_EXPOSED', relativeTimeMs: events.length })
    for (const field of stage.responseFields) {
      const choice = choose(stage, field)
      if (typeof choice !== 'string') {
        unansweredReasons.push({ nodeKey: stage.nodeKey, channelKey: field.fieldId, reason: choice.reason })
        continue
      }
      responses.push({ sceneKey: stage.nodeKey, channelKey: field.fieldId, responseValue: choice, responseRevision: 1, historyIdentity })
      events.push({ ...base, type: 'RESPONSE_FIRST_COMMITTED', channelKey: field.fieldId, responseValue: choice, responseRevision: 1, relativeTimeMs: events.length })
    }
    events.push({ ...base, type: 'NODE_CONFIRMED', relativeTimeMs: events.length })
  }
  if (module.currentStage(events, unansweredReasons) !== null) throw new Error('Unfinished learning module')
  return { schemaVersion: 1 as const, attemptEpoch: 1, responses, researchCapture: { events, unansweredReasons,
    captureVersion: 'situational-capture-v1' as const, definitionHash, assignmentIdentity: deriveSituationalAssignment(module.definition, attemptId, definitionHash).assignmentIdentity } }
}
