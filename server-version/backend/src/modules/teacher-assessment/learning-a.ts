import { z } from 'zod'
import { deriveSituationalAssignment } from '../situational/situation-assignment'
import { validateSituationalResearchCapture } from '../situational/situation-research-capture'
import type { SituationalRawSubmissionPayloadV1 } from '../situational/situational-raw-submission'
import { parseChoiceItem, type ChoiceItem } from './bank.schema'
import { projectChoiceItem } from './bank.compiler'
import { aggregateGroup } from './derived-scoring'
import { compileCaptureStages } from './evidence-module'
import { instructionStage, type EvidenceStage } from './evidence-stages'

const text = z.string().min(1)
const seconds = z.number().int().positive()
const group = z.object({ kind: z.literal('ITEMS'), stepId: text, itemIds: z.array(text) })
const material = z.object({ materialId: text, caseId: text, title: text, text, targetSeconds: seconds })
const caseSchema = z.object({
  caseId: text, title: text, materialId: text, baselineStimulus: text, nearStimulus: text, farStimulus: text, feedbackText: text,
  canReturnToCommittedStep: z.literal(false), withinStepBackAllowed: z.literal(true), feedbackMustBeIdenticalForAllResponses: z.literal(true),
  sequence: z.tuple([group, z.object({ kind: z.literal('MATERIAL'), stepId: text, materialId: text, ackLabel: text }), group,
    z.object({ kind: z.literal('STANDARD_FEEDBACK'), stepId: text, text, ackLabel: text, targetSeconds: seconds }), group, group]),
})
const itemHeader = z.object({ itemId: text, moduleId: z.literal('A-LEARNING'), caseId: text, stage: text })
const revision = itemHeader.extend({ type: z.literal('OPEN_TEXT'), stem: text, stimulus: text, maxCharacters: z.number().int().positive().max(2000),
  minCharacters: z.literal(0), targetSeconds: seconds, textLimitUnit: z.literal('UTF16_CODE_UNITS') })
const source = z.object({ dynamicCases: z.array(caseSchema).length(2), learningMaterials: z.array(material).length(2) })
const phases = ['baseline', 'near', 'far'] as const
type Phase = typeof phases[number]
type PhaseItem = { caseId: string; phase: Phase; nodeKey: string; item: ChoiceItem }

export function compileNewTeacherLearning(bank: unknown, module: { moduleId: string; title: string; items: unknown[] }, bankHash: string) {
  const records = source.parse(bank)
  if (records.dynamicCases.map(c => c.caseId).join(',') !== 'A-L1,A-L2') throw new Error('Invalid learning case order')
  const sourceItems = new Map(module.items.map(value => [itemHeader.parse(value).itemId, value]))
  const covered = new Set<string>()
  const keyed: PhaseItem[] = []
  const stages: EvidenceStage[] = [instructionStage(module.moduleId, module.title)]
  const exposureNodes: { caseId: string; material: string; feedback: string }[] = []
  for (const c of records.dynamicCases) {
    const [baseline, read, near, feedback, far, revise] = c.sequence
    const lesson = records.learningMaterials.find(m => m.caseId === c.caseId && m.materialId === c.materialId)
    if (!lesson || read.materialId !== c.materialId || feedback.text !== c.feedbackText) throw new Error('Learning material or feedback mismatch')
    const take = (id: string, phase: string) => {
      const value = sourceItems.get(id), header = itemHeader.parse(value)
      if (header.caseId !== c.caseId || header.stage !== phase || covered.has(id)) throw new Error('Invalid learning item membership')
      covered.add(id)
      return value
    }
    const choices = (step: z.infer<typeof group>, phase: Phase, stimulus: string): EvidenceStage => {
      if (step.itemIds.length !== 3) throw new Error('Expected three learning questions')
      const items = step.itemIds.map(id => parseChoiceItem(take(id, phase)))
      if (items.some(i => !i.binary || i.confidencePrompt || i.stimulus !== stimulus)) throw new Error('Unexpected learning question')
      keyed.push(...items.map(item => ({ caseId: c.caseId, phase, nodeKey: step.stepId, item })))
      return { nodeKey: step.stepId, stageId: phase, itemId: c.caseId, stem: c.title, stimulus,
        itemTargetSeconds: items.reduce((total, i) => total + i.targetSeconds, 0),
        responseFields: items.map(i => ({ type: 'CHOICE', requireAnswerOrReason: true, fieldId: i.itemId, prompt: i.stem, targetSeconds: i.targetSeconds, options: projectChoiceItem(i).options })) }
    }
    const reading = (stageId: 'MATERIAL' | 'STANDARD_FEEDBACK', nodeKey: string, stem: string, stimulus: string, duration: number, ack: string): EvidenceStage =>
      ({ nodeKey, stageId, itemId: c.caseId, stem, stimulus, itemTargetSeconds: duration,
        responseFields: [{ fieldId: 'disposition', type: 'CHOICE', requireAnswerOrReason: true, prompt: ack, options: [
          { optionId: 'READ', text: ack }, { optionId: 'SKIPPED', text: stageId === 'MATERIAL' ? '跳过此材料' : '跳过此反馈' },
        ] }] })
    if (revise.itemIds.length !== 1) throw new Error('Expected one learning revision')
    const open = revision.parse(take(revise.itemIds[0], 'revision'))
    stages.push(choices(baseline, 'baseline', c.baselineStimulus), reading('MATERIAL', read.stepId, lesson.title, lesson.text, lesson.targetSeconds, read.ackLabel),
      choices(near, 'near', c.nearStimulus), reading('STANDARD_FEEDBACK', feedback.stepId, c.title, feedback.text, feedback.targetSeconds, feedback.ackLabel),
      choices(far, 'far', c.farStimulus), { nodeKey: revise.stepId, stageId: 'revision', itemId: open.itemId, stem: open.stem, stimulus: open.stimulus,
        itemTargetSeconds: open.targetSeconds, responseFields: [{ type: 'TEXT', requireAnswerOrReason: true, fieldId: open.itemId, prompt: open.stem, maxLength: open.maxCharacters }] })
    exposureNodes.push({ caseId: c.caseId, material: read.stepId, feedback: feedback.stepId })
  }
  if (covered.size !== module.items.length) throw new Error('Unassigned learning item')
  const compiled = compileCaptureStages(module, stages, bankHash, true)

  // Consume the authoritative FINAL and the parent-bound native attempt identity.
  function factsFromFinal(attempt: { id: string; attemptEpoch: number }, raw: SituationalRawSubmissionPayloadV1) {
    if (!Number.isSafeInteger(attempt.attemptEpoch) || attempt.attemptEpoch < 1 || attempt.attemptEpoch !== raw.attemptEpoch) throw new Error('Learning attempt epoch mismatch')
    const definitionHash = compiled.runtime.sourceDefinitionHash
    const capture = validateSituationalResearchCapture({ definition: compiled.definition, definitionHash,
      assignment: deriveSituationalAssignment(compiled.definition, attempt.id, definitionHash), responses: raw.responses, capture: raw.researchCapture }, 'TEACHER')
    if (!capture) throw new Error('Missing learning capture')
    const pair = (scene: string, channel: string) => scene + ':' + channel
    const responses = new Map(raw.responses.map(r => [pair(r.sceneKey, r.channelKey), r.responseValue]))
    const reasons = new Map(capture.unansweredReasons?.map(r => [pair(r.nodeKey, r.channelKey), r.reason]))
    const items = keyed.map(({ caseId, phase, nodeKey, item }) => {
      const id = pair(nodeKey, item.itemId), value = responses.get(id)
      const option = item.options.find(o => o.optionId === value)
      const status = value === undefined ? (reasons.get(id) === 'TECHNICAL_FAILURE' ? 'TECHNICAL_INVALID' : 'SKIPPED')
        : value === 'DONT_KNOW' ? 'DONT_KNOW' : 'ANSWERED'
      return { caseId, phase, itemId: item.itemId, status, score: option?.score ?? (status === 'DONT_KNOW' ? 0 : null) }
    })
    const groupFacts = (phase: Phase, caseId?: string) => aggregateGroup(items.filter(i => i.phase === phase && (!caseId || i.caseId === caseId)).map(i => i.score), 1)
    const readingDisposition = (node: string) => {
      const key = pair(node, 'disposition')
      if (responses.get(key) === 'READ') return 'READ'
      return reasons.get(key) === 'TECHNICAL_FAILURE' ? 'TECHNICAL_INVALID' : 'SKIPPED'
    }
    const caseEvidence = exposureNodes.map(({ caseId, material, feedback }) => {
      const materialStatus = readingDisposition(material), feedbackStatus = readingDisposition(feedback)
      const materialViewed = materialStatus === 'READ', feedbackViewed = feedbackStatus === 'READ'
      return { caseId, materialStatus, feedbackStatus, materialViewed, feedbackViewed, learningInterpretationAllowed: materialViewed && feedbackViewed,
        flags: materialViewed && feedbackViewed ? [] : ['MATERIAL_NOT_VIEWED'],
        baseline: groupFacts('baseline', caseId), near: groupFacts('near', caseId), far: groupFacts('far', caseId) }
    })
    const baseline = groupFacts('baseline'), near = groupFacts('near'), far = groupFacts('far')
    const delta = (p: number | null) => p === null || baseline.percent === null ? null : p - baseline.percent
    return { items, caseEvidence, baseline, near, far, researchOnly: { rawDeltaNearMinusBaseline: delta(near.percent), rawDeltaFarMinusBaseline: delta(far.percent) } }
  }
  return { ...compiled, factsFromFinal }
}
