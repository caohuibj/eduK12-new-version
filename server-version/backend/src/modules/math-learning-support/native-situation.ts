import { randomUUID } from 'node:crypto'
import { compileSituationRuntime } from '../assessment-runtime/compiler'
import type { CompositePublicationSituationalSlot } from '../assessment-runtime/composite-publication-plan'
import type { SituationDefinitionV2, SituationalBranchFlowNode } from '../situational/situation-branching'
import type { SituationalResponse } from '../situational/situation-scoring'
import { type MathSupportBand } from './catalog'
import { loadMathSituationModule, normalizeMathSituationFinal } from './situation-materials'

const receiverChannel = 'choice'
const otherChannel = 'other'
const absentOptions = [
  { optionKey: 'not_exposed', label: '未接触或无法判断', nonanswerReason: 'UNABLE_TO_JUDGE' as const },
  { optionKey: 'declined', label: '暂不回答', nonanswerReason: 'DECLINED' as const },
]
const ratingKey = (value: number) => 'rating_' + value
const itemMetric = 'case_judgment'
type Material = ReturnType<typeof loadMathSituationModule>

export interface MathSupportSituationBinding {
  toolId: string
  materialBand: MathSupportBand
  identityHash: string
}

export function buildNativeMathSituationSlot(input: {
  toolId: string; slotKey: string; band: MathSupportBand; position: number
}): CompositePublicationSituationalSlot {
  const material = loadMathSituationModule(input.toolId, input.band)
  const { identity } = material
  const title = identity.role === 'PARENT' ? '家庭数学支持情境' : '课堂数学支持情境'
  const construct = 'math_support_situation'
  const scenes: SituationDefinitionV2['scenes'] = material.scenes.map((scene, index) => {
    if (scene.response_type === 'single_choice') return {
      sceneKey: scene.scenario_id, title: '数学案例判断', sortOrder: index,
      stimulus: { type: 'TEXT_V1', text: scene.stem }, primaryConstruct: construct, secondaryConstructs: [], situationFeatures: {},
      channels: [{
        channelKey: receiverChannel, responseType: 'SINGLE_CHOICE', purpose: 'PROFESSIONAL_JUDGMENT', prompt: scene.question,
        options: [...scene.options.map(option => ({ optionKey: option.option_id, label: option.text })), ...absentOptions],
      }],
    }
    return {
      sceneKey: scene.scenario_id, title, sortOrder: index,
      stimulus: { type: 'TEXT_V1', text: scene.stem + '\n\n' + scene.question }, primaryConstruct: construct,
      secondaryConstructs: [], situationFeatures: {},
      measurementBundle: {
        contractVersion: 'measurement-bundle-v1', maxRequiredResponses: 4, maxOptionalDiagnosticResponses: 1,
        maxTotalResponses: 5, estimatedSeconds: 120,
      },
      channels: [
        ...scene.options.map(option => ({
          channelKey: option.option_id, responseType: 'SINGLE_CHOICE' as const, purpose: 'BEHAVIOR_TENDENCY' as const,
          prompt: option.text, options: [
            ...scene.response_options.map(anchor => ({ optionKey: ratingKey(anchor.value), label: anchor.label })), ...absentOptions,
          ],
        })),
        ...(scene.optional_other_text ? [{
          channelKey: otherChannel, responseType: 'FREE_TEXT' as const, purpose: 'BEHAVIOR_TENDENCY' as const,
          prompt: scene.optional_other_text.label, maxLength: scene.optional_other_text.max_length,
        }] : []),
      ],
    }
  })
  const nodes: SituationalBranchFlowNode[] = scenes.map((scene, index) => ({
    nodeType: 'SCENE', sceneKey: scene.sceneKey, nodeKey: scene.sceneKey, motherSceneKey: scene.sceneKey,
    roundKey: '1', stepKey: 'reflection', transition: { type: 'NEXT', nextNodeKey: scenes[index + 1]?.sceneKey ?? 'done' },
    ...(material.scenes[index].response_type === 'independent_rating' ? { channelPolicies: scene.channels.map(channel => ({
      channelKey: channel.channelKey, required: channel.channelKey !== otherChannel,
      measurementRole: 'RAW_ONLY' as const, interactionRole: 'DIAGNOSTIC' as const,
      ...(channel.channelKey === otherChannel ? { showWhenAll: scene.channels.filter(choice => choice.channelKey !== otherChannel)
        .map(choice => ({ channelKey: choice.channelKey, optionKey: ratingKey(0) })) } : {}),
    })) } : {}),
  }))
  nodes.push({ nodeType: 'TERMINAL', nodeKey: 'done' })
  const objective = material.scenes.find(scene => scene.response_type === 'single_choice')
  const definition: SituationDefinitionV2 = {
    schemaVersion: 2, respondentType: identity.role, source: { title }, license: { status: 'self_authored', redistribution: 'restricted' },
    sampling: { strategy: 'BRANCH_REACHABLE' }, scenes, flow: { strategy: 'BRANCHING_DAG_V1', entryNodeKey: scenes[0].sceneKey, nodes },
    scoring: {
      scoringVersion: '1.0.0', choiceScores: [], model: {
        contractVersion: 'situational-model-v1', modelVersion: '1', modelKey: objective ? 'AUTHOR_KEY_SUM' : 'AUTHOR_REFLECTION',
        ...(objective ? { expertKey: objective.options.map(option => ({
          sceneKey: objective.scenario_id, channelKey: receiverChannel, optionKey: option.option_id,
          metricKey: itemMetric, contribution: option.correct ? 1 : 0,
        })) } : {}),
      },
      publishedMetrics: objective ? [{ key: itemMetric, label: '本题数学判断', construct, channelKey: receiverChannel,
        direction: 'descriptive', role: 'primary', displayPrecision: 0 }] : [],
    },
    report: {
      reportVersion: '1.0.0', primaryMetricKeys: objective ? [itemMetric] : [], metricOrder: objective ? [itemMetric] : [],
      interpretations: objective ? [{ metricKey: itemMetric, headline: '本题数学判断',
        summary: '结合这道案例的判断依据回看。', bands: [], guidance: [] }] : [],
      limitations: [], disclaimer: '用于回看本次情境选择。',
    },
    referencePolicy: { type: 'none' },
  }
  const compiledRuntime = compileSituationRuntime({ instrumentKey: input.toolId, instrumentVersion: identity.version, definition })
  return {
    unitType: 'SITUATIONAL', slotKey: input.slotKey, itemId: randomUUID(), instrumentKey: input.toolId,
    instrumentVersion: identity.version, title, required: false, position: input.position,
    definitionHash: compiledRuntime.sourceDefinitionHash, definition, compiledRuntime,
    mathSupportSituation: { toolId: input.toolId, materialBand: input.band, identityHash: identity.identityHash },
  }
}

const missingReason = (value: unknown) => value === 'not_exposed' ? 'NOT_EXPOSED' : value === 'declined' ? 'DECLINED' : 'UNANSWERED'

export function mathSupportSituationalFacts(binding: MathSupportSituationBinding, responses: readonly SituationalResponse[]) {
  const material: Material = loadMathSituationModule(binding.toolId, binding.materialBand)
  if (material.identity.identityHash !== binding.identityHash) throw new Error('MATH_SUPPORT_FROZEN_PLAN_CHANGED')
  const values = new Map(responses.map(response => [response.sceneKey + ':' + response.channelKey, response.responseValue]))
  const observed = material.scenes.map(scene => {
    const read = (channel: string) => values.get(scene.scenario_id + ':' + channel)
    if (scene.response_type === 'single_choice') {
      const value = read(receiverChannel)
      const key = scene.options.find(option => option.option_id === value)?.option_id
      return { mode: scene.response_type, scenarioId: scene.scenario_id,
        selection: key ? { optionId: key } : { optionId: null, missingReason: missingReason(value) } }
    }
    const other = read(otherChannel)
    return {
      mode: scene.response_type, scenarioId: scene.scenario_id,
      ratings: scene.options.map(option => {
        const value = read(option.option_id)
        const anchor = scene.response_options.find(candidate => ratingKey(candidate.value) === value)
        return anchor ? { optionId: option.option_id, value: anchor.value }
          : { optionId: option.option_id, value: null, missingReason: missingReason(value) }
      }),
      ...(typeof other === 'string' && other.trim() ? { otherText: other } : {}),
    }
  })
  const normalized = normalizeMathSituationFinal(material, observed)
  return {
    identityHash: binding.identityHash,
    scenes: normalized.scenes.map(scene => scene.mode === 'single_choice' ? scene : {
      scenarioId: scene.scenarioId, mode: scene.mode, ratings: scene.ratings,
      otherWhenAllZero: scene.otherWhenAllZero, hasOther: Boolean(scene.otherText),
    }),
  }
}
