import { compileSituationRuntime } from '../assessment-runtime/compiler'
import { canonicalHash, retainImmutableCanonicalValue } from '../assessment-runtime/canonical'
import { situationDefinitionV2Schema, type SituationalBranchSceneNode } from '../situational/situation-branching'
import type { SituationalChannelDefinition } from '../situational/situation-definition'
import { SUPPORTED_SITUATIONAL_MODEL_VERSIONS } from '../situational/situation-model-resolver'
import { currentOrderedNode } from '../situational/ordered-node-confirmation'
import type { SituationalResearchCapture } from '../situational/situation-scientific-contract'
import { evidenceStages, instructionStage, type EvidenceStage } from './evidence-stages'

export const evidenceModuleIds = ['A-REFLECTION', 'B-OBS', 'B-EXP', 'B-CREATE', 'C-RESOURCES', 'C-REVISION'] as const

export function compileEvidenceModule(module: { moduleId: string; title: string; items: unknown[] }, bankHash: string) {
  const stages = [instructionStage(module.moduleId, module.title), ...module.items.flatMap(evidenceStages)]
  const sequential = stages.some(stage => stage.stageId === 'FEEDBACK')
  return compileCaptureStages(module, stages, bankHash, sequential)
}

export function compileCaptureStages(module: { moduleId: string; title: string }, stages: EvidenceStage[], bankHash: string, sequential: boolean,
  transitions?: ReadonlyMap<string, SituationalBranchSceneNode['transition']>) {
  const byNode = new Map(structuredClone(stages).map(s => [s.nodeKey, s]))
  const terminal = module.moduleId + '-END'
  // Native raw storage needs field identities and constraints. The teacher delivery projection
  // owns authored prompts, materials and feedback. Even the full generic runner lacks that content.
  const scenes = stages.map((stage, index) => ({
    sceneKey: stage.nodeKey, title: stage.nodeKey, sortOrder: index, primaryConstruct: stage.itemId,
    stimulus: { type: 'TEXT_V1', text: stage.itemId },
    ...(stage.responseFields.length > 3 ? { measurementBundle: { contractVersion: 'measurement-bundle-v1',
      maxRequiredResponses: 1, maxOptionalDiagnosticResponses: stage.responseFields.length,
      maxTotalResponses: stage.responseFields.length, estimatedSeconds: stage.itemTargetSeconds } } : {}),
    channels: stage.responseFields.map((f): SituationalChannelDefinition => f.type === 'TEXT'
      ? { channelKey: f.fieldId, purpose: 'APPRAISAL', responseType: 'FREE_TEXT', prompt: f.fieldId, maxLength: f.maxLength }
      : { channelKey: f.fieldId, purpose: 'APPRAISAL', responseType: 'SINGLE_CHOICE', prompt: f.fieldId,
        options: f.options.map(o => ({ optionKey: o.optionId, label: o.optionId, ...(o.nonanswerReason ? { nonanswerReason: o.nonanswerReason } : {}) })) }),
  }))
  const nodes: SituationalBranchSceneNode[] = stages.map((s, i) => {
    const transition = transitions?.get(s.nodeKey)
    const decisionChannel = transition?.type === 'DECISION' ? transition.channelKey : null
    return {
      nodeType: 'SCENE', nodeKey: s.nodeKey, sceneKey: s.nodeKey, motherSceneKey: s.itemId, roundKey: s.stageId, stepKey: 'response',
      channelPolicies: s.responseFields.map(f => ({ channelKey: f.fieldId, required: f.type === 'CHOICE' && f.required === true,
        ...(f.requireAnswerOrReason ? { requireAnswerOrReason: true } : {}), interactionRole: decisionChannel === f.fieldId ? 'DECISION' : 'DIAGNOSTIC', measurementRole: 'RAW_ONLY' })),
      transition: transition ?? { type: 'NEXT', nextNodeKey: stages[i + 1]?.nodeKey ?? terminal },
    }
  })
  const definition = situationDefinitionV2Schema.parse({
    schemaVersion: 2, respondentType: 'ADULT_TEACHER', license: { status: 'self_authored', redistribution: 'restricted' },
    source: { title: module.title, citation: canonicalHash({ bankHash, stages }) }, sampling: { strategy: 'BRANCH_REACHABLE' },
    scenes, flow: { strategy: 'BRANCHING_DAG_V1', entryNodeKey: stages[0].nodeKey, ...(sequential ? { confirmationOrder: transitions ? 'CONFIRMED_PATH' : 'SEQUENTIAL' } : {}),
      nodes: [...nodes, { nodeType: 'TERMINAL', nodeKey: terminal }] },
    scoring: { scoringVersion: '1.0.0', publishedMetrics: [], model: { contractVersion: 'situational-model-v1',
      modelKey: 'RAW_CAPTURE', modelVersion: SUPPORTED_SITUATIONAL_MODEL_VERSIONS.RAW_CAPTURE } },
    report: { reportVersion: '1.0.0', primaryMetricKeys: [], metricOrder: [], disclaimer: '本模块保存原始证据。' }, referencePolicy: { type: 'none' },
  })
  const runtime = compileSituationRuntime({ instrumentKey: module.moduleId, instrumentVersion: '1.0.0', definition })

  retainImmutableCanonicalValue(definition)
  retainImmutableCanonicalValue(runtime)

  // The caller binds the attempt and assignment before providing its saved native event prefix.
  function currentStage(events: SituationalResearchCapture['events'], unansweredReasons?: SituationalResearchCapture['unansweredReasons']): EvidenceStage | null {
    const node = currentOrderedNode(definition, events, unansweredReasons)
    return node === null ? null : structuredClone(byNode.get(node)!)
  }
  function itemStage(nodeKey: string): EvidenceStage {
    if (sequential) throw new Error('Use confirmed history for staged delivery')
    const stage = byNode.get(nodeKey)
    if (!stage) throw new Error('Unknown evidence node')
    return structuredClone(stage)
  }
  return { moduleId: module.moduleId, definition, runtime, currentStage, itemStage }
}
