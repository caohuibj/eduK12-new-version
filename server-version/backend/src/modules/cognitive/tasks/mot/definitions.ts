import { metric } from '../../task-primitives'
export const measures = [
  {
    key: 'trackedRate',
    label: '追踪目标正确比例',
    unit: 'ratio',
    explanation: '在具有有效动画和完整作答的轮次中，选中的真目标占全部要求追踪的目标比例。',
  },
  {
    key: 'trackedCount',
    label: '选中真目标数',
    unit: 'count',
    explanation: '所有有效轮次中选中的真目标总数。',
  },
  {
    key: 'targetCount',
    label: '要求追踪目标数',
    unit: 'count',
    explanation: '有效轮次中预先标出的目标总数。',
  },
  {
    key: 'validTrials',
    label: '有效追踪轮数',
    unit: 'count',
    explanation: '具完整提示、运动、遮盖和作答且通过画面检查的轮数。',
  },
  {
    key: 'excludedTrials',
    label: '未计入轮数',
    unit: 'count',
    explanation: '已启动但因中断或画面表现异常而另列的轮数。',
  },
  {
    key: 'unseenTrials',
    label: '未呈现轮数',
    unit: 'count',
    explanation: '因提前终止未开始的轮数。',
  },
  {
    key: 'load2Rate',
    label: '2目标选对比例',
    unit: 'ratio',
    explanation: '有效轮次选中真目标数除以这些轮次的目标总数。',
  },
  {
    key: 'load2Hits',
    label: '2目标选中真目标数',
    unit: 'count',
    explanation: '此负荷有效轮次中选中的真目标累计数量。',
  },
  {
    key: 'load2Valid',
    label: '2目标有效轮数',
    unit: 'count',
    explanation: '此负荷具有完整且符合技术条件的轮数。',
  },
  {
    key: 'load3Rate',
    label: '3目标选对比例',
    unit: 'ratio',
    explanation: '有效轮次选中真目标数除以这些轮次的目标总数。',
  },
  {
    key: 'load3Hits',
    label: '3目标选中真目标数',
    unit: 'count',
    explanation: '此负荷有效轮次中选中的真目标累计数量。',
  },
  {
    key: 'load3Valid',
    label: '3目标有效轮数',
    unit: 'count',
    explanation: '此负荷具有完整且符合技术条件的轮数。',
  },
  {
    key: 'load5Rate',
    label: '5目标选对比例',
    unit: 'ratio',
    explanation: '有效轮次选中真目标数除以这些轮次的目标总数。',
  },
  {
    key: 'load5Hits',
    label: '5目标选中真目标数',
    unit: 'count',
    explanation: '此负荷有效轮次中选中的真目标累计数量。',
  },
  {
    key: 'load5Valid',
    label: '5目标有效轮数',
    unit: 'count',
    explanation: '此负荷具有完整且符合技术条件的轮数。',
  },
] as const
export const flags = [
  {
    key: 'noUsable',
    label: '没有有效追踪轮',
    effect: 'invalid',
    description: '没有符合运动呈现要求的完整轮次。',
  },
  {
    key: 'interrupted',
    label: '追踪提前中断',
    effect: 'limited',
    description: '离开页面、切换窗口或视野变化使后续数据不完整。',
  },
  {
    key: 'technicalExclusions',
    label: '有运动画面未计入',
    effect: 'limited',
    description: '提示、运动或遮盖阶段超时，运动画面曾长时间停顿，或绘帧数不足；该轮从各项命中统计中排除。',
  },
  {
    key: 'incompleteLoads',
    label: '部分负荷没有有效轮次',
    effect: 'limited',
    description: '至少一种目标数量缺少可判定的正式轮次。',
  },
] as const
export const main = ['trackedRate', 'load2Rate', 'load3Rate', 'load5Rate']
export const detail = measures.filter((m) => !main.includes(m.key)).map((m) => m.key)
export const metricDefinitions = Object.fromEntries(
  measures.map((m) => [
    m.key,
    metric(
      m.key,
      m.label,
      '多目标追踪',
      m.unit,
      'descriptive',
      main.includes(m.key) ? 'primary' : 'secondary',
      { description: m.explanation, precision: 3, availableProfiles: ['experience', 'standard', 'research'] },
    ),
  ]),
)
export const qualityDefinitions = Object.fromEntries(
  flags.map((f) => [f.key, { key: f.key, label: f.label, description: f.description }]),
)
export const disclaimer =
  '追踪数受校准、屏幕刷新、观看距离及选择方式影响。没有分龄常模，不据此推断最大追踪容量。'
