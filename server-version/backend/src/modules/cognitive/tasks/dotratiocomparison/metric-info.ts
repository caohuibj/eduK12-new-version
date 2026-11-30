export const metricInfo: Record<
  string,
  { label: string; explanation: string; valueUnit: 'count' | 'ratio' | 'ms' }
> = {
  scheduledCount: {
    label: '安排题数',
    explanation: '冻结的正式点阵数。',
    valueUnit: 'count',
  },
  answeredCount: {
    label: '实际选择数',
    explanation: '合格呈现中在时限内实际选择过左右一侧的题数。',
    valueUnit: 'count',
  },
  validCount: {
    label: '有效呈现数',
    explanation: '实际曝光、帧间隔、注视及完整性均合格，且无抢答的题数。含超时未答。',
    valueUnit: 'count',
  },
  correctCount: {
    label: '选对数',
    explanation: '有效呈现中选对点更多的一侧的题数。',
    valueUnit: 'count',
  },
  omissions: {
    label: '有效呈现未答数',
    explanation: '完整合格呈现后四秒内未选的题数。',
    valueUnit: 'count',
  },
  interruptedCount: {
    label: '中断排除数',
    explanation: '切窗、可见性或尺寸变化中断的题数。',
    valueUnit: 'count',
  },
  timingExcludedCount: {
    label: '时序排除数',
    explanation: '注视偏差超90毫秒、曝光偏差超40毫秒、帧间隔超过55毫秒或有效帧少于4的题数。',
    valueUnit: 'count',
  },
  prematureCount: {
    label: '抢答排除数',
    explanation: '有效进入本题但在点消失之前作答的题数，按中断优先归类。',
    valueUnit: 'count',
  },
  accuracy: {
    label: '总正确率',
    explanation: '至少有一次实际选择时，选对数除以包括超时未答在内的有效呈现数。没有选择时留空。',
    valueUnit: 'ratio',
  },
  medianExposureMs: {
    label: '实际曝光时间中位数',
    explanation: '合格呈现从点阵首次绘制帧到隐藏帧的浏览器时钟差。',
    valueUnit: 'ms',
  },
  halfCount: {
    label: '数量比 1∶2有效数',
    explanation: '该条件中刺激呈现合格且无抢答/中断的题数，含超时。',
    valueUnit: 'count',
  },
  halfCorrect: {
    label: '数量比 1∶2选对数',
    explanation: '该条件有效题中选对较多数目的次数。',
    valueUnit: 'count',
  },
  halfAccuracy: {
    label: '数量比 1∶2正确率',
    explanation: '该条件有实际选择时，选对数除以含未答在内的有效呈现数。没有实际选择时留空。',
    valueUnit: 'ratio',
  },
  twoThirdsCount: {
    label: '数量比 2∶3有效数',
    explanation: '该条件中刺激呈现合格且无抢答/中断的题数，含超时。',
    valueUnit: 'count',
  },
  twoThirdsCorrect: {
    label: '数量比 2∶3选对数',
    explanation: '该条件有效题中选对较多数目的次数。',
    valueUnit: 'count',
  },
  twoThirdsAccuracy: {
    label: '数量比 2∶3正确率',
    explanation: '该条件有实际选择时，选对数除以含未答在内的有效呈现数。没有实际选择时留空。',
    valueUnit: 'ratio',
  },
  threeQuartersCount: {
    label: '数量比 3∶4有效数',
    explanation: '该条件中刺激呈现合格且无抢答/中断的题数，含超时。',
    valueUnit: 'count',
  },
  threeQuartersCorrect: {
    label: '数量比 3∶4选对数',
    explanation: '该条件有效题中选对较多数目的次数。',
    valueUnit: 'count',
  },
  threeQuartersAccuracy: {
    label: '数量比 3∶4正确率',
    explanation: '该条件有实际选择时，选对数除以含未答在内的有效呈现数。没有实际选择时留空。',
    valueUnit: 'ratio',
  },
  sameSizeCount: {
    label: '单点等大有效数',
    explanation: '该条件中刺激呈现合格且无抢答/中断的题数，含超时。',
    valueUnit: 'count',
  },
  sameSizeCorrect: {
    label: '单点等大选对数',
    explanation: '该条件有效题中选对较多数目的次数。',
    valueUnit: 'count',
  },
  sameSizeAccuracy: {
    label: '单点等大正确率',
    explanation: '该条件有实际选择时，选对数除以含未答在内的有效呈现数。没有实际选择时留空。',
    valueUnit: 'ratio',
  },
  sameAreaCount: {
    label: '总点面积相等有效数',
    explanation: '该条件中刺激呈现合格且无抢答/中断的题数，含超时。',
    valueUnit: 'count',
  },
  sameAreaCorrect: {
    label: '总点面积相等选对数',
    explanation: '该条件有效题中选对较多数目的次数。',
    valueUnit: 'count',
  },
  sameAreaAccuracy: {
    label: '总点面积相等正确率',
    explanation: '该条件有实际选择时，选对数除以含未答在内的有效呈现数。没有实际选择时留空。',
    valueUnit: 'ratio',
  },
  reverseAreaCount: {
    label: '多点侧总面积较小有效数',
    explanation: '该条件中刺激呈现合格且无抢答/中断的题数，含超时。',
    valueUnit: 'count',
  },
  reverseAreaCorrect: {
    label: '多点侧总面积较小选对数',
    explanation: '该条件有效题中选对较多数目的次数。',
    valueUnit: 'count',
  },
  reverseAreaAccuracy: {
    label: '多点侧总面积较小正确率',
    explanation: '该条件有实际选择时，选对数除以含未答在内的有效呈现数。没有实际选择时留空。',
    valueUnit: 'ratio',
  },
  largerDotsCount: {
    label: '多点侧单点也较大有效数',
    explanation: '该条件中刺激呈现合格且无抢答/中断的题数，含超时。',
    valueUnit: 'count',
  },
  largerDotsCorrect: {
    label: '多点侧单点也较大选对数',
    explanation: '该条件有效题中选对较多数目的次数。',
    valueUnit: 'count',
  },
  largerDotsAccuracy: {
    label: '多点侧单点也较大正确率',
    explanation: '该条件有实际选择时，选对数除以含未答在内的有效呈现数。没有实际选择时留空。',
    valueUnit: 'ratio',
  },
  moreWideCount: {
    label: '多点侧分布范围较宽有效数',
    explanation: '该条件中刺激呈现合格且无抢答/中断的题数，含超时。',
    valueUnit: 'count',
  },
  moreWideCorrect: {
    label: '多点侧分布范围较宽选对数',
    explanation: '该条件有效题中选对较多数目的次数。',
    valueUnit: 'count',
  },
  moreWideAccuracy: {
    label: '多点侧分布范围较宽正确率',
    explanation: '该条件有实际选择时，选对数除以含未答在内的有效呈现数。没有实际选择时留空。',
    valueUnit: 'ratio',
  },
  moreNarrowCount: {
    label: '多点侧分布范围较窄有效数',
    explanation: '该条件中刺激呈现合格且无抢答/中断的题数，含超时。',
    valueUnit: 'count',
  },
  moreNarrowCorrect: {
    label: '多点侧分布范围较窄选对数',
    explanation: '该条件有效题中选对较多数目的次数。',
    valueUnit: 'count',
  },
  moreNarrowAccuracy: {
    label: '多点侧分布范围较窄正确率',
    explanation: '该条件有实际选择时，选对数除以含未答在内的有效呈现数。没有实际选择时留空。',
    valueUnit: 'ratio',
  },
}
export const primaryKeys = [
  'halfAccuracy',
  'twoThirdsAccuracy',
  'threeQuartersAccuracy',
  'reverseAreaAccuracy',
  'largerDotsAccuracy',
]
export const disclaimer =
  '屏幕刷新、对比度、观察距离及视觉空间策略影响表现。本地儿童试测、跨设备等值与年龄常模尚待完成。'
