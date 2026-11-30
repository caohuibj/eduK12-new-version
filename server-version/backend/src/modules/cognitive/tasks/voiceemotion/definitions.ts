import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['calmRate', 'joyRate', 'sadRate', 'angerRate']
export const rows: [string, string, 'count' | 'ratio', string][] = [
  ['calmRate', '平静标签一致率', 'ratio', '有效作答中选择与设计语气一致的比例。'],
  ['calmCorrect', '平静一致数', 'count', '与设计标签一致的作答数。'],
  ['calmCount', '平静有效作答数', 'count', '完整播放后实际选择语气的题数。'],
  ['joyRate', '愉快标签一致率', 'ratio', '有效作答中选择与设计语气一致的比例。'],
  ['joyCorrect', '愉快一致数', 'count', '与设计标签一致的作答数。'],
  ['joyCount', '愉快有效作答数', 'count', '完整播放后实际选择语气的题数。'],
  ['sadRate', '难过标签一致率', 'ratio', '有效作答中选择与设计语气一致的比例。'],
  ['sadCorrect', '难过一致数', 'count', '与设计标签一致的作答数。'],
  ['sadCount', '难过有效作答数', 'count', '完整播放后实际选择语气的题数。'],
  ['angerRate', '生气标签一致率', 'ratio', '有效作答中选择与设计语气一致的比例。'],
  ['angerCorrect', '生气一致数', 'count', '与设计标签一致的作答数。'],
  ['angerCount', '生气有效作答数', 'count', '完整播放后实际选择语气的题数。'],
  ['offered', '呈现段数', 'count', '有效区组的声音机会。'],
  ['unheard', '未听清段数', 'count', '未完成播放或明确表示未听清。'],
  ['skipped', '听完跳过数', 'count', '完整播放后主动跳过的次数。'],
  ['validBlocks', '有效区组', 'count', '完整且未中断的正式区组数。'],
  ['excludedBlocks', '排除区组', 'count', '失焦或播放时序异常的区组数。'],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(key, label, 'voiceemotion', unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary', {
      description,
    }),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['noValid', '没有有效材料', '本次没有可解释的完整正式记录。'],
    ['excluded', '存在无效材料', '播放中断或失焦影响声音观察；区组级与单段排除分别计数。'],
    ['sparse', '有效机会不足', '有指标缺少规定的机会数，请结合分母阅读。'],
  ].map(([key, label, description]) => [key, { key, label, description }]),
)
function profile(
  profile: CognitiveProfile,
  totalTrials: number,
  estimatedMinutes: [number, number],
): CognitiveProfileDefinition {
  return {
    profile,
    estimatedMinutes,
    configPatch: { totalTrials },
    reportCaveats: [
      '本档共' + totalTrials + '个正式区组。' + '先看每种语气听清且已答的段数，再读与该设计标签一致的比例。',
    ],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 5]),
  standard: profile('standard', 2, [4, 7]),
  research: profile('research', 3, [5, 10]),
}
