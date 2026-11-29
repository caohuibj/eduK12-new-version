import { metric } from '../../task-primitives'
export const measures = [
  {
    key: 'omissionRate',
    label: '城市漏按比例',
    unit: 'ratio',
    explanation: '有完整反应窗口的城市中没有新按键的比例。',
  },
  {
    key: 'falseAlarmRate',
    label: '山景误按比例',
    unit: 'ratio',
    explanation: '有完整反应窗口的山景中出现按键的比例。',
  },
  {
    key: 'goCount',
    label: '城市机会',
    unit: 'count',
    explanation: '实际呈现及归属窗口都结束的城市数。',
  },
  {
    key: 'noGoCount',
    label: '山景机会',
    unit: 'count',
    explanation: '实际呈现及归属窗口都结束的山景数。',
  },
  {
    key: 'hitCount',
    label: '城市命中',
    unit: 'count',
    explanation: '城市被正确按键的次数。',
  },
  {
    key: 'omissionCount',
    label: '城市漏按次数',
    unit: 'count',
    explanation: '完整城市机会中未归属按键的次数。',
  },
  {
    key: 'falseAlarmCount',
    label: '山景误按次数',
    unit: 'count',
    explanation: '山景机会中被误按的次数。',
  },
  {
    key: 'medianRtMs',
    label: '正确反应中位用时',
    unit: 'ms',
    explanation: '从该城市开始渐入至所归属的新按键的中位数。',
  },
  {
    key: 'rtSdMs',
    label: '正确反应用时标准差',
    unit: 'ms',
    explanation: '同一人本次正确城市反应时间的样本标准差，需要至少两次命中。',
  },
  {
    key: 'rtCv',
    label: '正确反应用时变异系数',
    unit: 'ratio',
    explanation: '正确反应时间的样本标准差除以平均值，需要至少两次命中。',
  },
  {
    key: 'rtCount',
    label: '计时命中数',
    unit: 'count',
    explanation: '进入正确反应用时统计的城市反应次数。',
  },
  {
    key: 'missingCount',
    label: '未获得完整机会的图片数',
    unit: 'count',
    explanation: '计划正式图片数减去完整城市与山景机会数。',
  },
  {
    key: 'maxFrameGapMs',
    label: '最大绘制间隔',
    unit: 'ms',
    explanation: '相邻实际绘制之间或最后绘制至停止之间最长的间隔。',
  },
] as const
export const flags = [
  {
    key: 'interrupted',
    label: '连续呈现提前结束',
    effect: 'invalid',
    description: '页面离开、失焦或记录中断，连续任务未完整完成。',
  },
  {
    key: 'paintStall',
    label: '渐变呈现停滞',
    effect: 'invalid',
    description: '某段至少半次渐变没有新的绘制回调，无法确定连续呈现。',
  },
  {
    key: 'noResponse',
    label: '未观察到可归属反应',
    effect: 'invalid',
    description: '没有可归属到完整图片的按键，无法解释表现。',
  },
  {
    key: 'insufficientRt',
    label: '反应用时样本少',
    effect: 'limited',
    description: '少于两次正确城市反应，无法估计波动。',
  },
] as const
export const main = ['omissionRate', 'falseAlarmRate', 'medianRtMs', 'rtSdMs']
export const detail = measures.filter((m) => !main.includes(m.key)).map((m) => m.key)
export const metricDefinitions = Object.fromEntries(
  measures.map((m) => [
    m.key,
    metric(
      m.key,
      m.label,
      '渐变持续操作',
      m.unit,
      'descriptive',
      main.includes(m.key) ? 'primary' : 'secondary',
      {
        description: m.explanation,
        precision: m.unit === 'ms' ? 1 : 3,
        availableProfiles: ['experience', 'research'],
      },
    ),
  ]),
)
export const qualityDefinitions = Object.fromEntries(
  flags.map((f) => [f.key, { key: f.key, label: f.label, description: f.description }]),
)
export const disclaimer =
  '体验版有10次山景机会，每次占10个百分点；研究版有32次，每次占3.125个百分点。设备、视力和疲劳会影响本次表现；没有同龄常模或临床界值。'
