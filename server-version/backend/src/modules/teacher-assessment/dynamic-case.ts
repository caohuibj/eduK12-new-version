import { z } from 'zod'

const text = z.string().min(1)
const action = z.object({ optionId: text, text, score: z.number().int().min(0).max(3),
  consequence: text, nextNodeId: text })
const round = z.object({ nodeId: text, round: z.number().int(), title: text, commonEvidence: text, prompt: text,
  actions: z.array(action).min(2), maxScore: z.literal(3), allowSkip: z.literal(true),
  allowStopCase: z.literal(true), skipNextNodeId: text })
const dynamicItem = z.object({ itemId: text, moduleId: z.literal('B-DYN'), type: z.literal('DYNAMIC_THREE_ROUND'),
  title: text, stem: text, targetSeconds: z.number().int().positive().optional(), stimulus: z.object({ entryNodeId: text, terminalNodeId: text, rounds: z.array(round).length(3) }) })
type DynamicCase = z.infer<typeof dynamicItem>

export function compileDynamicCase(raw: unknown) {
  const item = dynamicItem.parse(raw)
  const { entryNodeId, terminalNodeId, rounds } = item.stimulus
  const official = z.object({ key: z.record(text, z.record(text, z.number().int())).optional() }).parse(raw).key
  if (official && (Object.keys(official).length !== rounds.length || rounds.some(r => !official[r.nodeId] ||
      Object.keys(official[r.nodeId]).length !== r.actions.length || r.actions.some(a => official[r.nodeId][a.optionId] !== a.score)))) throw new Error('Invalid dynamic scoring key')
  const nodes = new Set([terminalNodeId, ...rounds.map(r => r.nodeId)])
  if (nodes.size !== 4 || entryNodeId !== rounds[0].nodeId) throw new Error('INVALID_DYNAMIC_GRAPH: ' + item.itemId)
  for (const [index, node] of rounds.entries()) {
    const next = rounds[index + 1]?.nodeId ?? terminalNodeId
    if (node.round !== index + 1 || node.skipNextNodeId !== next ||
      new Set(node.actions.map(a => a.optionId)).size !== node.actions.length ||
      node.actions.some(a => a.nextNodeId !== next)) throw new Error('INVALID_DYNAMIC_EDGE: ' + node.nodeId)
  }
  return item
}

type Decision = { nodeId: string } & ({ status: 'ANSWERED'; optionId: string } | { status: 'SKIPPED' | 'STOPPED' })

// The caller supplies only this attempt's server-confirmed decisions, in order.
// The client cannot request a future node or choose which consequence to reveal.
function replayDynamicCase(item: DynamicCase, history: readonly Decision[]) {
  const { rounds, terminalNodeId } = item.stimulus
  let stopped = false
  let consequence: string | null = null
  const scores: (number | null)[] = rounds.map(() => null)
  for (const [index, decision] of history.entries()) {
    const node = rounds[index]
    if (stopped || !node || decision.nodeId !== node.nodeId) throw new Error('INVALID_DYNAMIC_HISTORY')
    consequence = null
    if (decision.status === 'STOPPED') stopped = true
    else if (decision.status === 'ANSWERED') {
      const chosen = node.actions.find(a => a.optionId === decision.optionId)
      if (!chosen) throw new Error('UNKNOWN_DYNAMIC_ACTION')
      consequence = chosen.consequence
      scores[index] = chosen.score
    } else if (decision.status !== 'SKIPPED') throw new Error('INVALID_DYNAMIC_DECISION')
  }
  const current = stopped ? undefined : rounds[history.length]
  const delivery = { itemId: item.itemId, moduleId: item.moduleId, title: item.title, stem: item.stem,
    consequence, current: current ? { nodeId: current.nodeId, round: current.round, title: current.title,
      commonEvidence: current.commonEvidence, prompt: current.prompt,
      options: current.actions.map(({ optionId, text }) => ({ optionId, text })), allowSkip: current.allowSkip, allowStopCase: current.allowStopCase } : null }
  return { delivery, facts: { roundScores: scores, terminalNodeId: current || stopped ? null : terminalNodeId, stopped } }
}

export function projectDynamicCase(item: DynamicCase, history: readonly Decision[]) {
  return replayDynamicCase(item, history).delivery
}

export function scoreDynamicCase(item: DynamicCase, history: readonly Decision[]) {
  return replayDynamicCase(item, history).facts
}
