import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['fissionDifference', 'fusionDifference']
export const rows: [string, string, 'count' | 'ratio' | 'ms' | 'score', string][] = [
  [
    'fissionDifference',
    '一闪误报两次的条件差',
    'score',
    '一闪两声与一闪一声条件中报告两次的比例之差，以百分点计。',
  ],
  [
    'fusionDifference',
    '两闪误报一次的条件差',
    'score',
    '两闪一声与两闪两声条件中报告一次的比例之差，以百分点计。',
  ],
  ['estimatedVisualMinusAudioMs', '估计首帧减首声时差', 'ms', '浏览器首帧回调时间减估计第一声起点，可正可负。'],
  ['timingExcluded', '时序异常数', 'count', '声光呈现的持续时间或偏移不合格的题数。'],
  ['unanswered', '未判断数', 'count', '通过时序检查但选择无法判断的题数。'],
  ['oneTwoRate', '一闪两声报告2次的比例', 'ratio', '本条件有效已答题中报告目标数量的比例。'],
  ['oneTwoCount', '一闪两声有效分母', 'count', '本条件时序合格且有可判定回答的题数。'],
  ['oneOneRate', '一闪一声报告2次的比例', 'ratio', '本条件有效已答题中报告目标数量的比例。'],
  ['oneOneCount', '一闪一声有效分母', 'count', '本条件时序合格且有可判定回答的题数。'],
  ['twoOneRate', '两闪一声报告1次的比例', 'ratio', '本条件有效已答题中报告目标数量的比例。'],
  ['twoOneCount', '两闪一声有效分母', 'count', '本条件时序合格且有可判定回答的题数。'],
  ['twoTwoRate', '两闪两声报告1次的比例', 'ratio', '本条件有效已答题中报告目标数量的比例。'],
  ['twoTwoCount', '两闪两声有效分母', 'count', '本条件时序合格且有可判定回答的题数。'],
  ['oneSilentRate', '一闪无声报告1次的比例', 'ratio', '本条件有效已答题中报告目标数量的比例。'],
  ['oneSilentCount', '一闪无声有效分母', 'count', '本条件时序合格且有可判定回答的题数。'],
  ['twoSilentRate', '两闪无声报告2次的比例', 'ratio', '本条件有效已答题中报告目标数量的比例。'],
  ['twoSilentCount', '两闪无声有效分母', 'count', '本条件时序合格且有可判定回答的题数。'],
  ['soundOnlyOneRate', '零闪一声报告0次的比例', 'ratio', '本条件有效已答题中报告目标数量的比例。'],
  ['soundOnlyOneCount', '零闪一声有效分母', 'count', '本条件时序合格且有可判定回答的题数。'],
  ['soundOnlyTwoRate', '零闪两声报告0次的比例', 'ratio', '本条件有效已答题中报告目标数量的比例。'],
  ['soundOnlyTwoCount', '零闪两声有效分母', 'count', '本条件时序合格且有可判定回答的题数。'],
  ['validBlocks', '有效记录数', 'count', '满足当前协议的完整材料或访次数。'],
  ['excludedBlocks', '排除记录数', 'count', '因时序、缺访或中断而排除的材料或访次数。'],
]
rows.push(
  ...([
    [
      'calibratedVisualMinusAudioMs',
      '校准后首帧减首声时差',
      'ms',
      '仅对施测台和音频时钟匹配的题，加入独立实测的屏幕及音频残差后汇总。',
    ],
  ] as [string, string, 'count' | 'ratio' | 'ms' | 'score', string][]),
)
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(key, label, 'soundflash', unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary', {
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
    ['excluded', '存在无效材料', '单题显示偏移或呈现时长超出容差时排除该题，切窗中断整组。'],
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
      '本档共' + totalTrials + '个正式区组。' + '先看单通道条件及各分母，再读冲突相对于一致条件的百分点差。',
    ],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 4]),
  standard: profile('standard', 2, [4, 7]),
  research: profile('research', 3, [5, 9]),
}
