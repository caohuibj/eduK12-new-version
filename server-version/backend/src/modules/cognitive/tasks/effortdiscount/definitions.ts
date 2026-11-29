import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['choiceRate2', 'choiceRate4', 'choiceRate6']
export const rows: [string, string, 'count' | 'ratio', string][] = [
  ['choiceRate2', '同为2分时选交替规则的比例', 'ratio', '交替工作奖励2分时选它的轮数除以该档机会数。'],
  ['choiceRate4', '4分时选交替规则的比例', 'ratio', '交替工作奖励4分时选它的轮数除以该档机会数。'],
  ['choiceRate6', '6分时选交替规则的比例', 'ratio', '交替工作奖励6分时选它的轮数除以该档机会数。'],
  ['offers', '有效选择轮数', 'count', '完成选择及后续工作记录的轮数。'],
  ['switchChoices', '交替规则选择数', 'count', '选定交替规则的次数。'],
  ['completedOffers', '四题均作答轮数', 'count', '四题均给出分类选择的轮数。'],
  ['earnedOffers', '达到奖励条件轮数', 'count', '四题中至少答对三题的轮数。'],
  ['skippedItems', '工作题跳过数', 'count', '选定工作后实际跳过的分类题数。'],
  ['earnedPoints', '实际任务积分', 'count', '满足工作要求后实际挣得的任务积分。'],
  ['offers2', '2分机会数', 'count', '交替工作给2分的可选轮数。'],
  ['offers4', '4分机会数', 'count', '交替工作给4分的可选轮数。'],
  ['offers6', '6分机会数', 'count', '交替工作给6分的可选轮数。'],
  ['validBlocks', '有效区组', 'count', '全过程完成且呈现与时序合格的区组数。'],
  [
    'excludedBlocks',
    '中断或时序异常区组',
    'count',
    '存在切窗、失焦或定时显示异常的区组，保留原始记录并排除其测量结果。',
  ],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(key, label, 'effortdiscount', unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary', {
      description,
    }),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['noValid', '没有有效区组', '所有区组均因测量条件不足而排除。'],
    ['excluded', '部分区组被排除', '中断或定时呈现超出协议容差的区组单列。'],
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
    reportCaveats: ['本档共' + totalTrials + '个正式区组。' + '结合每档选择机会、跳过题目与实际完成情况阅读。'],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 6]),
  standard: profile('standard', 2, [4, 12]),
  research: profile('research', 3, [6, 18]),
}
