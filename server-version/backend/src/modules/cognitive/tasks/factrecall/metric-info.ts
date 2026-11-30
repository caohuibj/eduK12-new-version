export const metricInfo: Record<
  string,
  { label: string; explanation: string; valueUnit: 'count' | 'ratio' | 'ms' }
> = {
  scheduledCount: {
    label: '安排题数',
    explanation: '冻结的本次正式问题总数。',
    valueUnit: 'count',
  },
  validCount: {
    label: '有效题数',
    explanation: '未中断的正式问题数，含主动未答。',
    valueUnit: 'count',
  },
  answeredCount: {
    label: '输入作答数',
    explanation: '有效题中确认输入文字或数字的题数。',
    valueUnit: 'count',
  },
  correctCount: {
    label: '可接受答案命中数',
    explanation: '保守规范化后与本题冻结的可接受答案之一完整相同。',
    valueUnit: 'count',
  },
  unmatchedCount: {
    label: '输入未匹配数',
    explanation: '输入非空但未命中词表的题数；开放表达也可能超出词表。',
    valueUnit: 'count',
  },
  unansweredCount: {
    label: '主动未答数',
    explanation: '选择想不起来或不作答而未提交答案的有效题数。',
    valueUnit: 'count',
  },
  interruptedCount: {
    label: '中断题数',
    explanation: '读题或录入时切窗，本题整体从计分中排除。',
    valueUnit: 'count',
  },
  recallAccuracy: {
    label: '有效题提取正确率',
    explanation: '可接受答案命中数除以有效题数，主动未答占分母。',
    valueUnit: 'ratio',
  },
  answeredAccuracy: {
    label: '已答题匹配率',
    explanation: '可接受答案命中数除以输入作答数。',
    valueUnit: 'ratio',
  },
  medianRecallMs: {
    label: '正确提取标记时间中位数',
    explanation: '仅限匹配答案，从题目出现到自己点击想到了的时间。包含读题和按键时间。',
    valueUnit: 'ms',
  },
  medianEntryMs: {
    label: '文字输入时间中位数',
    explanation: '有效输入题中，从标记想起到确认文字的时间。',
    valueUnit: 'ms',
  },
}
export const primaryKeys = ['recallAccuracy', 'medianRecallMs']
export const disclaimer =
  '开放答案词表可能遗漏合理表达。当前无法根据单题推断知识缺陷。小学一至六年级分三档，材料尚待目标年级认知访谈、等值及常模研究。识字、输入法能力和课程经历影响答题。'
