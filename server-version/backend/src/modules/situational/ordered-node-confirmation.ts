import type { SituationDefinitionV2 } from './situation-branching'
import type { SituationalResearchCapture } from './situation-scientific-contract'

// Replay only the server-held prefix for delivery. FINAL additionally checks the full capture,
// including frozen assignment, answer values, revisions, history identities and exposure times.
export function currentOrderedNode(definition: SituationDefinitionV2, events: SituationalResearchCapture['events'],
  unansweredReasons: SituationalResearchCapture['unansweredReasons'] = []): string | null {
  if (!definition.flow.confirmationOrder) throw new Error('Definition has no sequential confirmation policy')
  const nodes = new Map(definition.flow.nodes.map(n => [n.nodeKey, n]))
  const scenes = new Map(definition.scenes.map(s => [s.sceneKey, s]))
  const missing = new Set(unansweredReasons.filter(r => r.reason === 'PARTICIPANT_SKIPPED' || r.reason === 'TECHNICAL_FAILURE').map(r => r.nodeKey + ':' + r.channelKey))
  let currentKey = definition.flow.entryNodeKey
  let exposed = false
  const values = new Map<string, string | number>()
  for (const event of events) {
    const node = nodes.get(currentKey)
    if (node?.nodeType !== 'SCENE' || event.nodeKey !== currentKey) throw new Error('Stage is locked or not yet available')
    if (event.type === 'NODE_EXPOSED') { exposed = true; continue }
    if (!exposed) throw new Error('Stage must be exposed before use')
    if (event.type === 'RESPONSE_INVALIDATED') values.delete(event.channelKey!)
    if (event.type === 'RESPONSE_FIRST_COMMITTED' || event.type === 'RESPONSE_CHANGED') {
      values.set(event.channelKey!, event.responseValue!)
    }
    if (event.type !== 'NODE_CONFIRMED') continue
    const scene = scenes.get(node.sceneKey)
    if (!scene) throw new Error('Invalid confirmation scene')
    for (const channel of scene.channels) {
      const policy = node.channelPolicies?.find(p => p.channelKey === channel.channelKey)
      const value = values.get(channel.channelKey)
      if (policy?.requireAnswerOrReason) {
        const hasReason = missing.has(node.nodeKey + ':' + channel.channelKey)
        if ((value === undefined && !hasReason) || (value !== undefined && hasReason)) throw new Error('Stage requires a response or explicit unanswered reason')
        if (value !== undefined && channel.responseType === 'FREE_TEXT' && (typeof value !== 'string' || !value.trim() || value.length > channel.maxLength)) {
          throw new Error('Invalid text at stage confirmation')
        }
        if (value !== undefined && channel.responseType === 'SINGLE_CHOICE' && !channel.options.some(o => o.optionKey === value)) {
          throw new Error('Invalid option at stage confirmation')
        }
      }
      if (policy?.required === false) continue
      if (value === undefined || (channel.responseType === 'SINGLE_CHOICE' &&
        !channel.options.some(o => o.optionKey === value && !o.nonanswerReason))) throw new Error('Missing stage confirmation response')
    }
    const transition = node.transition
    if (transition.type === 'NEXT') currentKey = transition.nextNodeKey
    else {
      if (definition.flow.confirmationOrder !== 'CONFIRMED_PATH') throw new Error('Invalid sequential definition')
      const branch = transition.branches.find(b => b.optionKey === values.get(transition.channelKey))
      if (!branch) throw new Error('Missing confirmed routing choice')
      currentKey = branch.nextNodeKey
    }
    exposed = false
    values.clear()
  }
  const current = nodes.get(currentKey)
  if (!current) throw new Error('Unknown sequential node')
  return current.nodeType === 'TERMINAL' ? null : current.nodeKey
}
