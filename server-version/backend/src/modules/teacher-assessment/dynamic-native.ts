import type { SituationalBranchSceneNode } from '../situational/situation-branching'
import { deriveSituationalAssignment } from '../situational/situation-assignment'
import { validateSituationalResearchCapture } from '../situational/situation-research-capture'
import type { SituationalRawSubmissionPayloadV1 } from '../situational/situational-raw-submission'
import { compileCaptureStages } from './evidence-module'
import { instructionStage, type EvidenceStage } from './evidence-stages'
import type { compileDynamicCase } from './dynamic-case'

type Case = ReturnType<typeof compileDynamicCase>

export function compileDynamicModule(module: { moduleId: string; title: string }, sourceCases: Case[], bankHash: string) {
  const cases = structuredClone(sourceCases)
  if (!cases.length) throw new Error('Missing dynamic cases')
  const transitions = new Map<string, SituationalBranchSceneNode['transition']>()
  const stages = [instructionStage(module.moduleId, module.title)]
  for (const [i, item] of cases.entries()) {
    const duration = item.targetSeconds
    if (!duration) throw new Error('Missing dynamic case time budget')
    const nextCase = cases[i + 1]?.stimulus.entryNodeId ?? module.moduleId + '-END'
    for (const [j, round] of item.stimulus.rounds.entries()) {
      const nextRound = item.stimulus.rounds[j + 1]?.nodeId ?? nextCase
      const options = round.actions.map(a => ({ optionId: a.optionId, text: a.text }))
      const controls = [{ optionId: 'DONT_KNOW', text: '暂时无法判断' }, { optionId: 'SKIPPED', text: '跳过本轮' },
        { optionId: 'STOPPED', text: '结束本情境' }]
      if (options.some(o => controls.some(c => c.optionId === o.optionId))) throw new Error('Reserved dynamic action')
      stages.push({ nodeKey: round.nodeId, itemId: item.itemId, stageId: 'R' + round.round, stem: round.prompt, itemStem: item.stem,
        stimulus: round.commonEvidence, itemTargetSeconds: duration, responseFields: [
          { fieldId: 'action', type: 'CHOICE', required: true, prompt: round.prompt, options: [...options, ...controls] }] })
      const branches = controls.map(c => ({ optionKey: c.optionId, nextNodeKey: c.optionId === 'STOPPED' ? nextCase : nextRound }))
      for (const action of round.actions) {
        const nodeKey = round.nodeId + '-AFTER-' + action.optionId
        branches.push({ optionKey: action.optionId, nextNodeKey: nodeKey })
        stages.push({ nodeKey, itemId: item.itemId, stageId: 'R' + round.round + '-AFTER-' + action.optionId, stem: action.consequence,
          itemTargetSeconds: duration, responseFields: [{ fieldId: 'continue', type: 'CHOICE', required: true, prompt: '继续',
            options: [{ optionId: 'CONTINUE', text: '继续' }, { optionId: 'DECLINED', text: '稍后继续', nonanswerReason: 'DECLINED' }] }] })
        transitions.set(nodeKey, { type: 'NEXT', nextNodeKey: nextRound })
      }
      transitions.set(round.nodeId, { type: 'DECISION', channelKey: 'action', branches })
    }
  }
  const compiled = compileCaptureStages(module, stages, bankHash, true, transitions)
  function factsFromFinal(attempt: { id: string; attemptEpoch: number }, raw: SituationalRawSubmissionPayloadV1) {
    if (!Number.isSafeInteger(attempt.attemptEpoch) || attempt.attemptEpoch < 1 || raw.attemptEpoch !== attempt.attemptEpoch) throw new Error('Dynamic attempt epoch mismatch')
    const definitionHash = compiled.runtime.sourceDefinitionHash
    validateSituationalResearchCapture({ definition: compiled.definition, definitionHash,
      assignment: deriveSituationalAssignment(compiled.definition, attempt.id, definitionHash), responses: raw.responses, capture: raw.researchCapture }, 'TEACHER')
    const decisions = new Map(raw.responses.filter(r => r.channelKey === 'action').map(r => [r.sceneKey, r.responseValue]))
    return cases.map(item => {
      const rounds = item.stimulus.rounds.map(r => {
        const value = decisions.get(r.nodeId), chosen = r.actions.find(a => a.optionId === value)
        const status = chosen ? 'ANSWERED' : value === 'SKIPPED' || value === 'DONT_KNOW' || value === 'STOPPED' ? value : 'NOT_REACHED'
        return { nodeId: r.nodeId, status, optionId: chosen?.optionId ?? null, score: chosen?.score ?? null }
      })
      const stoppedAt = item.stimulus.rounds.find(r => decisions.get(r.nodeId) === 'STOPPED')?.nodeId ?? null
      const scores = rounds.flatMap(r => r.score !== null ? [r.score] : [])
      return { itemId: item.itemId, rounds, stoppedAt, terminalNodeId: stoppedAt ? null : item.stimulus.terminalNodeId,
        roundScores: rounds.map(r => r.score), assignedRounds: rounds.length, validRounds: scores.length,
        earned: scores.length ? scores.reduce((sum, v) => sum + v, 0) : null, validMax: scores.length ? 3 * scores.length : null, targetMax: 3 * rounds.length }
    })
  }
  return { ...compiled, factsFromFinal }
}
