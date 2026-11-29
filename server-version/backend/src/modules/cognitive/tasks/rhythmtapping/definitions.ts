import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['estimatedAsynchronyMs', 'continuationCv']
export const rows: [string, string, 'count' | 'ratio' | 'ms' | 'score', string][] = [
  [
    'estimatedAsynchronyMs',
    '跟拍绝对偏差（软件估计）',
    'ms',
    '按键和对应调度拍点的绝对时间差均值，至少四次有效配对。',
  ],
  [
    'continuationCv',
    '无声段间隔变异系数',
    'ratio',
    '每个合格无声段连续间隔的样本标准差除以均值，再按组平均，至少三个间隔。',
  ],
  ['continuationIntervalMs', '无声按键间隔', 'ms', '有效无声段连续按键间隔均值。'],
  ['pacedHits', '有声配对数', 'count', '去掉开始两拍后进入窗口的敲击数。'],
  ['silentHits', '无声配对数', 'count', '静音阶段进入对应窗口的敲击数。'],
  ['extraTaps', '额外敲击数', 'count', '窗外和同槽多余的敲击数。'],
  ['intervalCount', '连续无声间隔数', 'count', '两个相邻无声槽都有敲击的间隔数。'],
  ['validBlocks', '有效记录数', 'count', '满足当前协议的完整材料或访次数。'],
  ['excludedBlocks', '排除记录数', 'count', '因时序、缺访或中断而排除的材料或访次数。'],
]
rows.push(
  ...([
    [
      'calibratedAsynchronyMs',
      '校准后跟拍绝对偏差',
      'ms',
      '仅用冻结设备校准匹配的配对，扣除输入事件延迟和声音调度偏差，至少四次配对。',
    ],
  ] as [string, string, 'count' | 'ratio' | 'ms' | 'score', string][]),
)
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(key, label, 'rhythmtapping', unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary', {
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
    ['excluded', '存在无效材料', '声音暂停、中断或调度异常的整组排除。'],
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
    reportCaveats: [
      '本档共' + totalTrials + '个正式区组。' + '先看配对数及排除数，再解释软件估计偏差和延续变异。',
    ],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 4]),
  standard: profile('standard', 2, [4, 7]),
  research: profile('research', 3, [5, 9]),
}
