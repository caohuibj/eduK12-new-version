export const metricInfo: Record<
  string,
  { label: string; explanation: string; valueUnit: 'count' | 'ratio' }
> = {
  scheduledCount: {
    label: '安排情境数',
    explanation: '本次冻结配置安排的正式情境总数。',
    valueUnit: 'count',
  },
  interruptedCount: {
    label: '中断情境数',
    explanation: '阅读或作答中切窗的情境数；整题从能力指标中排除。',
    valueUnit: 'count',
  },
  skippedCount: {
    label: '跳过问题数',
    explanation: '未中断的情境内主动选择不作答的问题数。',
    valueUnit: 'count',
  },
  comparisonCount: {
    label: '对照判断有效数',
    explanation: '未中断并回答第一问的情境数。',
    valueUnit: 'count',
  },
  comparisonCorrect: {
    label: '有效对照选对数',
    explanation: '第一问正确选出只有目标因素不同的两组的次数。',
    valueUnit: 'count',
  },
  comparisonAccuracy: {
    label: '有效对照选择正确率',
    explanation: '对照选对数除以对照判断有效数；没有有效题时不计算。',
    valueUnit: 'ratio',
  },
  conclusionCount: {
    label: '结论判断有效数',
    explanation: '未中断并回答第二问的情境数。',
    valueUnit: 'count',
  },
  conclusionCorrect: {
    label: '证据结论选对数',
    explanation: '面对第二份独立记录，正确限定结论范围的次数。',
    valueUnit: 'count',
  },
  conclusionAccuracy: {
    label: '证据结论正确率',
    explanation: '结论选对数除以结论判断有效数；与第一问选择无关。',
    valueUnit: 'ratio',
  },
}
export const rateKeys = ['comparisonAccuracy', 'conclusionAccuracy']
export const countKeys = Object.keys(metricInfo).filter((key) => !rateKeys.includes(key))
export const disclaimer = '分别看选择对照和解释证据的表现。结果受实验经验与阅读理解影响，尚无本地年龄常模。'
