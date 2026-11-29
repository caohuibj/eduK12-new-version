import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { structureLabels } from './definitions'
import { structures } from './protocol'

const metrics: CognitiveParticipantPresentationV1['metrics'] = {}
const rule = '本类答对数除以未中断题数，含主动跳过的题。本类题都未作答时不估计正确率。'
for (const [key, label, meaning] of [
  ['magnitudeAccuracy', '不等值分数比较正确率', '两边实际大小不同时是否选对较大的一边。'],
  ['equivalenceAccuracy', '等值分数识别正确率', '两边以不同分子、分母写出相同大小时是否选了相等。'],
] as const) metrics[key] = { label, explanation: meaning + rule, valueUnit: 'ratio' }

function addCounts(key: string, name: string) {
  metrics[key + 'Valid'] = { label: name + '题未中断数', explanation: '本类题目中全程未切窗或失焦的题数，保留主动跳过的题。', valueUnit: 'count' }
  metrics[key + 'Answered'] = { label: name + '题作答数', explanation: '本类未中断题中实际选择了一个分数关系的题数。', valueUnit: 'count' }
  metrics[key + 'Correct'] = { label: name + '题答对数', explanation: '本类未中断题中判断正确的题数。', valueUnit: 'count' }
}
addCounts('magnitude', '不等值')
for (const key of structures) {
  addCounts(key, structureLabels[key])
  if (key !== 'equivalent') metrics[key + 'Accuracy'] = { label: structureLabels[key] + '题正确率', explanation: rule, valueUnit: 'ratio' }
}
for (const [key, label, explanation] of [
  ['validTrials', '未中断题数', '全程未切换窗口的正式题数。'], ['answeredTrials', '有效作答题数', '未中断且实际选择了关系的正式题数。'],
  ['correctTrials', '答对题数', '有效作答中判断正确的题数。'], ['plannedTrials', '正式题数', '本档计划的题目总数。'],
  ['skippedTrials', '主动跳过题数', '未中断题中选择暂时不会的题数。'], ['interruptedTrials', '中断题数', '在处理本题时曾切换窗口或失焦的题数，计分时排除。'],
]) metrics[key] = { label, explanation, valueUnit: 'count' }

const primary = ['magnitudeAccuracy', 'equivalenceAccuracy', 'correctTrials', 'answeredTrials']
const process = Object.keys(metrics).filter(key => !primary.includes(key))
const disclaimer = '本次结果只描述这组正真分数判断。已有课程经验、通分熟练度和题量都会影响结果。当前版本没有经验证的本地年龄常模或诊断界值。'
const nextStep = '挑两道你想弄明白的题，用同样长的纸带画一画，再用相同的单位比较。'
const profile = (n: number, profileLabel: string) => ({
  tier: 'PILOT' as const, profileLabel, showProductIndex: false, participantConclusion: '分别观察大小比较和相等判断的记录。',
  reportCaveats: ['本档共' + n + '题，每种结构' + n / 5 + '题。单一题型的结果容易受个别题影响。', disclaimer],
})
const metricHelp = Object.fromEntries(primary.map(key => [key, { label: metrics[key].label, explanation: metrics[key].explanation! }]))
const metricNotes = Object.fromEntries(Object.entries(metrics).map(([key, metric]) =>
  [key, { definition: metric.explanation!, readingHint: '请结合该题型的作答数、未中断数和跳过情况阅读。' }]))

export const participantPresentations: CognitiveParticipantPresentationV1[] = [{
  schemaVersion: 1, testType: 'fractionrelations', engineVersion: '1.0.0', scoringVersion: '1.0.0', presentationVersion: '3.0.0',
  title: '分数大小与等值关系', metrics, hiddenMetrics: [], singleHiddenMetrics: [], disclaimer, practicalTips: [nextStep], suppressTips: false,
  protocols: { experience: profile(10, '体验版'), standard: profile(20, '正式版'), research: profile(30, '研究版') },
  reportReading: {
    version: '3.0.0', title: '分子和分母一起看', introduction: '两份同样大的东西可以有不同的分法。这里分别记录你怎样判断哪一份更多，以及什么时候两份一样多。',
    summary: { template: '本次有 {validTrials} 道未中断的题，其中你选择了 {answeredTrials} 道，答对 {correctTrials} 道。', metricKeys: ['validTrials', 'answeredTrials', 'correctTrials'] },
    studentMetricKeys: primary, processMetricKeys: process, withholdFlags: ['noUsableResponses'], metricGates: {}, nextStep,
    chart: { kind: 'metrics', metricKeys: ['magnitudeAccuracy', 'equivalenceAccuracy'] },
    popular: { conceptTitle: '同一个整体怎样分', concept: '分母表示把同一个整体分成多少相等的份，分子表示取了多少份。',
      takeaway: '先找份的大小，再看取了几份。有时两种写法正好一样多。',
      exampleTitle: '一半可以有两种写法', example: '把一条纸带分两份取一份，再把同样长的纸带分四份取两份，两次取到的长度相等。',
      scene: 'rules', frames: [{ title: '确定整体', text: '比较相同大小的整体。' }, { title: '看份的大小', text: '分母不同，单位份可能不同。' }, { title: '一起比较', text: '用相同大小的份数比较取到的量。' }],
      boundary: disclaimer, metricHelp },
    professional: { construct: '已学分数学生的符号真分数大小比较与等值关系判断。',
      procedure: '每10题含同分母、同分子、两个分量线索均与真实大小一致、两个分量线索均与真实大小冲突、等值五类各2题。各不等值题型的较大一侧左右平衡。自定步速。',
      interpretation: '对不同分母、不同分子的非等值题，分子和分母都较大的那个分数可能较大（一致）或较小（冲突）。二者按互补分数构造，配平分母及绝对大小差。比较各题型正确数、分母与跳过情况。单次错误不能判定个人使用了某种策略。',
      confounders: ['尚未学过相关内容时不能解释本测验。', '单位分数理解、通分经验、数值距离和题目熟悉度可能影响判断。', '少量条件内题目不足以估计稳定个体特质，等值题均为正真分数。'],
      metricNotes, configFields: [{ key: 'totalTrials', label: '正式题数' }, { key: 'stimulusSetVersion', label: '材料版本' }] },
  },
}]
