import type { SituationalRawSubmissionPayloadV1 } from '../situational/situational-raw-submission'
import { acknowledged, confidenceLevels, instructionChannel } from './bank.compiler'
import { deriveChoiceFacts } from './derived-scoring'
import type { FixedChoiceModule } from './release.manifest'

// PR2 must bind the canonical receipt, epoch, owner and runtime hashes before calling this adapter.
export function factsFromNativeChoices(module: FixedChoiceModule, raw: SituationalRawSubmissionPayloadV1) {
  const entry = module.moduleId + '-ENTRY'
  const items = new Map(module.items.map(i => [i.itemId, i]))
  const answers = new Map<string, string>()
  const confidence = new Map<string, number>()
  let entered = false
  for (const r of raw.responses) {
    if (r.sceneKey === entry && r.channelKey === instructionChannel) {
      if (entered || r.responseValue !== acknowledged) throw new Error('INVALID_INSTRUCTION_CONFIRMATION')
      entered = true
      continue
    }
    const item = items.get(r.sceneKey)
    if (!item || typeof r.responseValue !== 'string') throw new Error('INVALID_NATIVE_RESPONSE')
    if (r.channelKey === 'answer' && !answers.has(r.sceneKey)) {
      answers.set(r.sceneKey, r.responseValue)
    } else if (r.channelKey === 'confidence' && !confidence.has(r.sceneKey) && item.confidencePrompt) {
      const p = confidenceLevels.find(v => 'c' + v === r.responseValue)
      if (!p) throw new Error('INVALID_NATIVE_CONFIDENCE')
      confidence.set(r.sceneKey, p)
    } else throw new Error('INVALID_NATIVE_CHANNEL')
  }
  if (!entered) throw new Error('INSTRUCTION_CONFIRMATION_REQUIRED')
  const missing = new Map<string, string>()
  for (const reason of raw.researchCapture?.unansweredReasons ?? []) {
    const item = items.get(reason.nodeKey)
    if (!item) throw new Error('INVALID_MISSINGNESS_ITEM')
    if (reason.channelKey === 'confidence' && item.confidencePrompt && !confidence.has(reason.nodeKey)) continue
    if (reason.channelKey !== 'answer' || answers.has(reason.nodeKey) || missing.has(reason.nodeKey)) throw new Error('CONFLICTING_MISSINGNESS')
    missing.set(reason.nodeKey, reason.reason === 'TECHNICAL_FAILURE' ? 'TECHNICAL_INVALID' : 'SKIPPED')
  }
  const exposed = new Set(raw.researchCapture?.events.filter(event => event.type === 'NODE_EXPOSED').map(event => event.nodeKey))
  const observations = module.items.map(item => {
    const itemId = item.itemId
    const optionId = answers.get(itemId)
    const p = confidence.get(itemId)
    if (!optionId || optionId === 'UNABLE_TO_JUDGE') {
      if (p !== undefined || (optionId && item.binary)) throw new Error('INVALID_NATIVE_RESPONSE')
      if (optionId) return module.scenario === 'A'
        ? { itemId, status: 'SKIPPED', reason: 'UNCERTAIN' }
        : { itemId, status: 'DONT_KNOW' }
      if (!raw.researchCapture) throw new Error('MISSING_EXPOSURE_EVIDENCE: ' + itemId)
      if (exposed.has(itemId) && !missing.has(itemId)) throw new Error('MISSING_ANSWER_REASON: ' + itemId)
      return { itemId, status: missing.get(itemId) ?? 'NOT_REACHED' }
    }
    if (optionId === 'DONT_KNOW') {
      if (!item.binary) throw new Error('INVALID_NATIVE_RESPONSE')
      return { itemId, status: 'DONT_KNOW', confidence: p }
    }
    return { itemId, status: 'ANSWERED', optionId, confidence: p }
  })
  return deriveChoiceFacts(module, observations)
}
