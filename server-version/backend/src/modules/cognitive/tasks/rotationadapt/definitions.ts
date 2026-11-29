import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['adaptationDeg', 'aftereffectDeg']
export const rows: [string, string, 'count' | 'ratio' | 'ms' | 'score', string][] = [
  ['adaptationDeg', '旋转早晚误差差', 'score', '早期反馈方向误差减去晚期反馈方向误差，单位为度。'],
  ['aftereffectDeg', '撤除后效', 'score', '定向后的基线手部方向误差减去撤除阶段误差，单位为度。'],
  ['baselineDeg', '基线误差', 'score', '最初四次指向端点相对目标的定向角误差。'],
  ['earlyFeedbackDeg', '旋转早期反馈误差', 'score', '旋转开始四次的屏幕反馈方向误差。'],
  ['lateFeedbackDeg', '旋转晚期反馈误差', 'score', '旋转末尾四次的屏幕反馈方向误差。'],
  ['washoutDeg', '撤除方向误差', 'score', '撤除旋转后四次的方向误差。'],
  ['validMoves', '有效指向数', 'count', '完整合格区组的指向总数。'],
  ['validBlocks', '有效记录数', 'count', '满足当前协议的完整材料或访次数。'],
  ['excludedBlocks', '排除记录数', 'count', '因时序、缺访或中断而排除的材料或访次数。'],
]
rows.push(
  ...([
    [
      'rigPointErrorPx',
      '校准记录的最大定位误差',
      'score',
      '已匹配装置在独立校准中记录的最大定位误差，单位为像素。',
    ],
  ] as [string, string, 'count' | 'ratio' | 'ms' | 'score', string][]),
)
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(key, label, 'rotationadapt', unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary', {
      description,
    }),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    [
      'unverifiedDevice',
      '缺少匹配的独立设备校准',
      '当前官方记录的施测台、软件时钟或几何条件未核对到独立校准，软件估计的适用范围有限。',
    ],
    ['noValid', '没有有效材料', '本次没有可解释的完整正式记录。'],
    ['excluded', '存在无效材料', '越界、设备变更、路径不完整或切窗的区组排除。'],
    ['sparse', '有指标缺少解释条件', '有指标缺少必要机会数或匹配的设备校准，请结合各项分母与设备条件阅读。'],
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
    reportCaveats: ['本档共' + totalTrials + '个正式区组。' + '结合基线、早晚旋转误差和撤除后的反向偏移阅读。'],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 4]),
  standard: profile('standard', 2, [4, 7]),
  research: profile('research', 3, [5, 9]),
}
