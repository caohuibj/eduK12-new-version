import type { SituationDefinitionV2 } from './situation-branching'
import type { SituationalResearchCapture } from './situation-scientific-contract'

// Replay only the server-held prefix for delivery. FINAL additionally checks the full capture,
// including frozen assignment, answer values, revisions, history identities and exposure times.
export function currentOrderedNode(definition: SituationDefinitionV2, events: SituationalResearchCapture['events']): string | null {
  if (definition.flow.confirmationOrder !== 'SEQUENTIAL') throw new Error('Definition has no sequential confirmation policy')
  const nodes = new Map(definition.flow.nodes.map(n => [n.nodeKey, n]))
  const scenes = new Map(definition.scenes.map(s => [s.sceneKey, s]))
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
    if (!scene || node.transition.type !== 'NEXT') throw new Error('Invalid sequential definition')
    for (const channel of scene.channels) {
      if (node.channelPolicies?.find(p => p.channelKey === channel.channelKey)?.required === false) continue
      const value = values.get(channel.channelKey)
      if (value === undefined || (channel.responseType === 'SINGLE_CHOICE' &&
        !channel.options.some(o => o.optionKey === value && !o.nonanswerReason))) throw new Error('Missing stage confirmation response')
    }
    currentKey = node.transition.nextNodeKey
    exposed = false
    values.clear()
  }
  const current = nodes.get(currentKey)
  if (!current) throw new Error('Unknown sequential node')
  return current.nodeType === 'TERMINAL' ? null : current.nodeKey
}
