import type { MetricDefinition } from '../../cognitive.types'
import { metric } from '../../task-primitives'

type MetricText = { label: string; explanation: string; displayUnit?: string; valueLabels?: Record<string,string> }
export const readingMeasures: Record<string, MetricText> = {
  netCharactersPerMinute: { label: '每分钟校正字数', explanation: '答对句子里的汉字总数减去答错句子里的汉字总数，再除以实际计时分钟数。标点不计字数。负值表示答错句所含字数更多。', displayUnit: '字/分钟' },
  netSentencesPerMinute: { label: '每分钟校正句数', explanation: '答对句数减去答错句数，再除以计时分钟数。跳过、留在屏幕上来不及答和未呈现的句子均不扣分。', displayUnit: '句/分钟' },
  correctSentencesPerMinute: { label: '每分钟答对句数', explanation: '答对句数除以计时分钟数。此项没有扣除错答，可与校正句数对照。', displayUnit: '句/分钟' },
  errorRate: { label: '已判断句子的错误率', explanation: '答错句数除以实际作出真假判断的句数。跳过或时间到未答的句子不进入分母。' },
  effectiveSeconds: { label: '实际计时阅读时长', explanation: '从首句出现至冻结时限，若读完全部材料则截至末句操作。包含阅读较慢或尚未完成最后一句的时间。', displayUnit: '秒' },
  answeredCount: { label: '已判断句数', explanation: '选择了符合或不符合常识的句数。' },
  correctCount: { label: '答对句数', explanation: '选择与该句题键相符的句数。' },
  errorCount: { label: '答错句数', explanation: '明确选择了与题键相反答案的句数。' },
  correctCharacterCount: { label: '答对句中的字数', explanation: '答对句子中所有汉字的总数，每个汉字计一次。' },
  errorCharacterCount: { label: '答错句中的字数', explanation: '答错句子中所有汉字的总数，用于扣除猜答带来的收益。' },
  skippedCount: { label: '主动跳过句数', explanation: '主动选择跳过的句数，单独保留。' },
  unfinishedCount: { label: '已呈现未答句数', explanation: '测验结束时已显示但尚未判断或跳过的句数。' },
  unreachedCount: { label: '未呈现句数', explanation: '本年级48句材料中，从未呈现的句数。' },
}
const rates = new Set(['netCharactersPerMinute','netSentencesPerMinute','correctSentencesPerMinute'])
const signed = new Set(['netCharactersPerMinute','netSentencesPerMinute'])
export const readingMetrics: Record<string, MetricDefinition> = Object.fromEntries(Object.entries(readingMeasures).map(([key,row]) => {
  const unit = key === 'errorRate' ? 'ratio' : 'count'
  return [key, metric(key,row.label,'中文句子默读流畅性',unit,signed.has(key) ? 'signed' : key === 'errorRate' ? 'lower_is_better' : 'descriptive',
    key === 'netCharactersPerMinute' || key === 'netSentencesPerMinute' ? 'primary' : 'secondary', {
      description: row.explanation, ...(rates.has(key) || key === 'effectiveSeconds' ? {valueType:'number',precision:1} : {}),
    })]
}))
export const disclaimer = '本报告描述本次限时阅读和真假判断。原创材料尚未建立年级常模，不能据此判断阅读障碍、阅读年龄或学生排名。'
export const processKeys = ['netSentencesPerMinute','correctSentencesPerMinute','correctCount','errorCount','correctCharacterCount','errorCharacterCount','effectiveSeconds','skippedCount','unfinishedCount','unreachedCount' ]
