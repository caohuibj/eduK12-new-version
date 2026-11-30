import { SUPPORTED_SITUATIONAL_MODEL_VERSIONS } from '../situational/situation-model-resolver'
import { compileSituationRuntime } from '../assessment-runtime/compiler'
import { situationDefinitionV2Schema, type SituationalBranchSceneNode } from '../situational/situation-branching'
import type { SituationalChannelDefinition } from '../situational/situation-definition'
import type { ChoiceItem } from './bank.schema'
import type { FixedChoiceModule } from './release.manifest'

export const confidenceLevels = [25, 50, 75, 95] as const
export const instructionChannel = 'instruction_confirm'
export const acknowledged = 'ACKNOWLEDGED'

export function projectChoiceItem(item: ChoiceItem) {
  const options = item.options.map(({ optionId, text }) => ({ optionId, text }))
  options.push(item.binary ? { optionId: 'DONT_KNOW', text: item.moduleId.startsWith('B-') ? '暂时无法判断' : '我不知道' } :
    { optionId: 'UNABLE_TO_JUDGE', text: item.moduleId.startsWith('A-') ? '尚不能判断' : '暂时无法判断' })
  return {
    itemId: item.itemId, moduleId: item.moduleId, type: item.type,
    stem: item.stem, stimulus: item.stimulus, options, targetSeconds: item.targetSeconds,
    responseFields: item.confidencePrompt ? [{ fieldId: 'confidence', prompt: item.confidencePrompt,
      options: confidenceLevels.map(p => ({ optionId: 'c' + p, text: p + '%' })) }] : [],
  }
}

export function compileFixedChoiceModule(module: FixedChoiceModule) {
  const prompt = '我已理解，开始本模块'
  const entry = module.moduleId + '-ENTRY'
  const end = module.moduleId + '-END'
  const scenes = module.items.map((item, index) => {
    const delivery = projectChoiceItem(item)
    const channels: SituationalChannelDefinition[] = [{
      channelKey: 'answer', responseType: 'SINGLE_CHOICE', purpose: 'PROFESSIONAL_JUDGMENT',
      scoredConstruct: item.itemId, prompt: delivery.stem,
      options: delivery.options.map(({ optionId, text }) => ({ optionKey: optionId, label: text,
        ...(optionId === 'UNABLE_TO_JUDGE' ? { nonanswerReason: 'UNABLE_TO_JUDGE' as const } : {}) })),
    }]
    for (const field of delivery.responseFields) channels.push({
      channelKey: field.fieldId, responseType: 'SINGLE_CHOICE', purpose: 'CONFIDENCE', prompt: field.prompt,
      options: field.options.map(o => ({ optionKey: o.optionId, label: o.text })),
    })
    return { sceneKey: item.itemId, sortOrder: index + 1, title: item.itemId,
      primaryConstruct: item.itemId, stimulus: { type: 'TEXT_V1' as const, text: item.stimulus }, channels }
  })
  // Leaving the entry screen does not start an attempt. Only the affirmative click can
  // produce a teacher receipt. The native choice primitive requires two visible options.
  scenes.unshift({ sceneKey: entry, title: module.title, sortOrder: 0, primaryConstruct: instructionChannel,
    stimulus: { type: 'TEXT_V1', text: module.title }, channels: [{
      channelKey: instructionChannel, responseType: 'SINGLE_CHOICE', purpose: 'APPRAISAL', prompt,
      options: [{ optionKey: acknowledged, label: prompt }, { optionKey: 'DECLINED', label: '稍后开始', nonanswerReason: 'DECLINED' }],
    }] })
  const nodes: SituationalBranchSceneNode[] = scenes.map((scene, i) => ({
    nodeType: 'SCENE', nodeKey: scene.sceneKey, sceneKey: scene.sceneKey,
    motherSceneKey: module.moduleId, roundKey: scene.sceneKey, stepKey: 'response',
    channelPolicies: scene.channels.map(c => ({ channelKey: c.channelKey, required: c.channelKey === instructionChannel,
      measurementRole: c.channelKey === 'answer' ? 'SCORED' : 'RAW_ONLY',
      interactionRole: c.channelKey === 'answer' ? 'DECISION' : 'DIAGNOSTIC' })),
    ...(module.scenario === 'A' && scene.channels.some(c => c.channelKey === 'confidence') ? { responseStages: [
      { stageKey: 'answer', kind: 'CHOICE' as const, channelKeys: ['answer'] },
      { stageKey: 'confidence', kind: 'POST_CHOICE_PROBE' as const, channelKeys: ['confidence'] },
    ] } : {}),
    transition: { type: 'NEXT', nextNodeKey: scenes[i + 1]?.sceneKey ?? end },
  }))
  // One native metric per actual question preserves raw item evidence even for mixed C forms.
  const metrics = module.items.map(item => ({ key: item.itemId, label: item.itemId,
    construct: item.itemId, channelKey: 'answer', direction: 'descriptive', role: 'primary' }))
  const expertKey = module.items.flatMap(item => {
    const scores = item.options.map(o => ({ optionKey: o.optionId, contribution: o.score }))
    if (item.binary) scores.push({ optionKey: 'DONT_KNOW', contribution: 0 })
    return scores.map(score => ({ sceneKey: item.itemId, channelKey: 'answer', metricKey: item.itemId, ...score }))
  })
  const definition = situationDefinitionV2Schema.parse({
    schemaVersion: 2, respondentType: 'ADULT_TEACHER', source: { title: module.title },
    license: { status: 'self_authored', redistribution: 'restricted' }, sampling: { strategy: 'BRANCH_REACHABLE' },
    scenes, flow: { strategy: 'BRANCHING_DAG_V1', entryNodeKey: entry, nodes: [...nodes, { nodeKey: end, nodeType: 'TERMINAL' }] },
    scoring: { scoringVersion: module.scoringVersion, publishedMetrics: metrics,
      model: { contractVersion: 'situational-model-v1', modelKey: 'AUTHOR_KEY_SUM', modelVersion: SUPPORTED_SITUATIONAL_MODEL_VERSIONS.AUTHOR_KEY_SUM, expertKey } },
    report: { reportVersion: module.reportVersion, primaryMetricKeys: metrics.map(m => m.key), metricOrder: metrics.map(m => m.key),
      interpretations: module.items.map(item => ({ metricKey: item.itemId, headline: item.itemId, summary: item.stem })),
      disclaimer: '研究开发阶段的任务描述，不构成职业资格评价。' },
    referencePolicy: { type: 'none' },
  })
  const runtime = compileSituationRuntime({ instrumentKey: module.moduleId, instrumentVersion: module.contentVersion, definition })
  return { definition, runtime }
}
