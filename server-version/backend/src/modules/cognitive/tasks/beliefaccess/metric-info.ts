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
  beliefAnswered: {
    label: '观点问已答数',
    explanation: '未中断且回答了人物观点问题的情境数；不代表控制题通过。',
    valueUnit: 'count',
  },
  factCorrect: {
    label: '事实控制选对数',
    explanation: '未中断且实际情况题答对的情境数。',
    valueUnit: 'count',
  },
  factCount: {
    label: '事实控制有效数',
    explanation: '未中断且回答实际情况题的情境数。',
    valueUnit: 'count',
  },
  memoryCorrect: {
    label: '记忆控制选对数',
    explanation: '未中断且关键经历题答对的情境数。',
    valueUnit: 'count',
  },
  memoryCount: {
    label: '记忆控制有效数',
    explanation: '未中断且回答关键经历题的情境数。',
    valueUnit: 'count',
  },
  controlFailedCount: {
    label: '控制未通过情境数',
    explanation: '未中断但事实或记忆任一错误或跳过，无法解释人物观点的情境数。',
    valueUnit: 'count',
  },
  controlledCount: {
    label: '可解释观点题数',
    explanation: '两道控制均正确且人物观点已作答的情境数。',
    valueUnit: 'count',
  },
  controlledCorrect: {
    label: '可解释观点选对数',
    explanation: '可解释情境中观点选择正确的题数。',
    valueUnit: 'count',
  },
  controlledAccuracy: {
    label: '通过控制后的观点正确率',
    explanation: '可解释观点选对数除以可解释观点题数。分母为零时留空。',
    valueUnit: 'ratio',
  },
  falseBeliefCount: {
    label: '错误信念有效数',
    explanation: '仅计人物拥有错误信念、两项控制通过且已回答观点的情境。',
    valueUnit: 'count',
  },
  falseBeliefCorrect: {
    label: '错误信念选对数',
    explanation: '可解释的错误信念情境中观点正确数。',
    valueUnit: 'count',
  },
  falseBeliefAccuracy: {
    label: '错误信念推断正确率',
    explanation: '错误信念选对数除以该类可解释题数。',
    valueUnit: 'ratio',
  },
  accessCount: {
    label: '知识可及性有效数',
    explanation: '仅计根据获得、未获得或转达信息作答，且两项控制通过的已答情境。',
    valueUnit: 'count',
  },
  accessCorrect: {
    label: '知识可及性选对数',
    explanation: '可解释的知情范围题中观点正确数。',
    valueUnit: 'count',
  },
  accessAccuracy: {
    label: '知识可及性推断正确率',
    explanation: '知识可及性选对数除以该类可解释题数。',
    valueUnit: 'ratio',
  },
}
export const rateKeys = ['controlledAccuracy', 'falseBeliefAccuracy', 'accessAccuracy']
export const countKeys = Object.keys(metricInfo).filter((key) => !rateKeys.includes(key))
export const disclaimer =
  '按分龄材料解释本次人物观点推断。故事理解、工作记忆及语言经验影响作答，尚无本地年龄常模。'
