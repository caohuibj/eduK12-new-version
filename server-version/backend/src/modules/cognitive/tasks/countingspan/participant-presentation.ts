import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'

const metrics: CognitiveParticipantPresentationV1['metrics'] = {
  countingAccuracy: { label: '点数正确率', valueUnit: 'ratio', explanation: '点对屏数除以有效组内总屏数。部分屏没数清时仍保留在分母中，全部未报数时不估计。' },
  recallPositionAccuracy: { label: '按序回忆位置得分率', valueUnit: 'ratio', explanation: '回忆的数字与相同位置的真实圆数一致就得1分，再除以有效组内总位置数。填错和留空均不得分，全未回忆时不估计。' },
  ownCountRecallAccuracy: { label: '本人所报数字的配对一致率', valueUnit: 'ratio', explanation: '回忆与本人先前所报数字相同的位置数，除以两阶段都实际填过数字的位置数。两阶段任一留空，该位置不进入此比率。没有任何两阶段都作答的位置时不估计。即使最初数错，也可以记住自己报过的数字。' },
}
for (const [key, label, explanation] of [
  ['countCorrect', '点对屏数', '点数答案与真实圆数一致的屏数。'],
  ['recallCorrectPositions', '位置回忆正确数', '数字和呈现位置都与真实圆数一致的次数。'],
  ['ownCountMatches', '与本人所报数字一致的位置数', '两阶段在相同位置填入同一数字的次数。'],
  ['pairedAnswers', '两阶段均作答的位置数', '先点数又确实填写回忆数字的位置数。'],
  ['validSets', '有效组数', '从开始点数至提交回忆期间，未发生切屏或失焦的组数。'],
  ['scheduledSets', '正式组数', '正式协议计划的组数，不含练习。'],
  ['validPositions', '有效组内总位置数', '所有未中断组的屏数之和。每一屏也对应一个回忆位置。'],
  ['countAnswered', '已作答的点数屏数', '有效组内确实选择了一个数字的点数屏数。'],
  ['recallAnswered', '已作答的回忆位置数', '有效组内确实填写了数字的回忆位置数。'],
  ['countOmissions', '点数漏答屏数', '在有效组内选择没数清的屏数。'],
  ['recallOmissions', '回忆漏答位置数', '在有效组内标作记不清的位置数。'],
  ['interruptedSets', '中断组数', '作答时曾失焦或切屏的整组数量。该组点数和回忆记录均排除。'],
]) metrics[key] = { label, explanation, valueUnit: 'count' }

const disclaimer = '本次记录反映一边点数、一边记序的作业表现。尚无本地年龄常模，也不能据此估算最大记忆广度。'
const nextStep = '先看圆是否数对，再看数字是否回到原来的位置。若数圆吃力，可先练习逐一点数。'
const profile = (n: number, label: string) => ({ tier: 'PILOT' as const, profileLabel: label, showProductIndex: false,
  participantConclusion: '把点数和按顺序回忆放在一起阅读。', reportCaveats: ['本档共' + n + '组，每组2至4屏。', disclaimer] })
const main = ['recallPositionAccuracy', 'countingAccuracy', 'recallCorrectPositions', 'validPositions']
const counts = Object.keys(metrics).filter(key => !main.includes(key))
const metricHelp = Object.fromEntries(main.map(key => [key, { label: metrics[key].label, explanation: metrics[key].explanation! }]))
const metricNotes = Object.fromEntries(Object.entries(metrics).map(([key, metric]) =>
  [key, { definition: metric.explanation!, readingHint: '结合点数、回忆和有效组数量阅读。' }]))

export const participantPresentations: CognitiveParticipantPresentationV1[] = [{
  schemaVersion: 1, testType: 'countingspan', engineVersion: '1.0.0', scoringVersion: '1.0.0', presentationVersion: '3.0.0',
  title: '儿童计数广度', metrics, hiddenMetrics: [], singleHiddenMetrics: [], disclaimer, practicalTips: [nextStep], suppressTips: false,
  protocols: { experience: profile(3, '体验版'), standard: profile(6, '正式版'), research: profile(9, '研究版') },
  reportReading: {
    version: '3.0.0', title: '数完这一屏，还记得前一屏吗', introduction: '每屏先报告圆形的数量，一组结束后再把每个数字放回原来的位置。两个步骤分别计分。',
    summary: { template: '本次有 {validPositions} 个位置可核对。你给 {countAnswered} 屏报了数，在回忆时填写了 {recallAnswered} 个位置。', metricKeys: ['validPositions', 'countAnswered', 'recallAnswered'] },
    studentMetricKeys: main, processMetricKeys: counts, withholdFlags: ['noUsableData'], metricGates: {}, nextStep,
    chart: { kind: 'metrics', metricKeys: ['countingAccuracy', 'recallPositionAccuracy'] },
    popular: { conceptTitle: '边数边记', concept: '看到新一屏时，既要数清眼前的圆，又要记住前面数过的数量。',
      takeaway: '有时圆数对了，却把两个数字放反；也可能记得自己报过的数字，但最初把圆数错了。',
      exampleTitle: '三个数字分开算', example: '三屏真实数量是3、5、2。回忆填3、留空、2，就答对了第1位和第3位，共得2个位置分。',
      scene: 'sequence', frames: [{ title: '数这一屏', text: '只数蓝色圆形。' }, { title: '把数留下', text: '继续点下一屏，记住前一屏的数量。' }, { title: '按位置填', text: '记不清中间一位，可以留空，后面数字填回原位。' }],
      boundary: disclaimer, metricHelp },
    professional: { construct: '复杂广度，计数加工与有序保持的协调。', procedure: '自定步速。每三个组中，2、3、4屏各一组，次序由会话种子决定。每屏12个图形，目标为2至7个圆。',
      interpretation: '客观位置部分得分以各屏真实圆数为准，并与点数正确率并列。本人所报数字的配对一致率只在两个阶段均有数字的位置计算，须同读配对样本数。它用于区分算错后记住、算对后忘记等情况。全组中断排除；有效组内部分漏答保留分母，没有该阶段作答时比率不可估计。',
      confounders: ['点数熟练程度、视力、形状辨认与对输入顺序的理解。', '自定步速允许复述和采用不同的点数策略。', '80%点数正确率为项目内过程提示线，不是常模或经验证的能力界值。'],
      metricNotes, configFields: [{ key: 'totalTrials', label: '正式组数' }, { key: 'stimulusSetVersion', label: '刺激版本' }] },
  },
}]
