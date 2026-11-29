import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { comparisons, conditions, conditionNames } from './conditions'

const metrics: CognitiveParticipantPresentationV1['metrics'] = {}
for (const { key, label, first, second } of comparisons) {
  metrics[key + 'MeanRtDifferenceMs'] = {
    label, explanation: conditionNames[first] + '时答对的平均用时，减去' + conditionNames[second] + '时答对的平均用时。正值表示前一种条件本次较慢，负值表示较快。',
    valueUnit: 'ms',
  }
}
for (const condition of conditions) {
  const name = conditionNames[condition]
  metrics[condition + 'Accuracy'] = { label: name + '正确率', explanation: name + '下答对次数除以有效试次数。有效试次中的漏答和错误都在分母中。', valueUnit: 'ratio' }
  metrics[condition + 'ValidCount'] = { label: name + '有效试次', explanation: '排除提前、干扰和计时偏差后，' + name + '下保留的次数。', valueUnit: 'count' }
  metrics[condition + 'CorrectCount'] = { label: name + '答对次数', explanation: name + '下有效且方向选对的次数。', valueUnit: 'count' }
  metrics[condition + 'CorrectMeanRtMs'] = { label: name + '正确反应平均用时', explanation: name + '下有效正确反应从目标出现到首次作答的平均毫秒数。', valueUnit: 'ms' }
}
Object.assign(metrics, {
  accuracy: { label: '总体正确率', explanation: '有效正式试次中答对的比例，其中的漏答和错误均计入分母。', valueUnit: 'ratio' },
  validTrials: { label: '有效试次', explanation: '有效且时序符合协议的正式记录数。', valueUnit: 'count' },
  scheduledTrials: { label: '正式试次', explanation: '所选档位计划并完成的正式试次，不含练习。', valueUnit: 'count' },
  omissions: { label: '有效试次中的漏答', explanation: '计时正常、没有抢答或中断，但目标出现后没有及时选择的次数。', valueUnit: 'count' },
  prematureCount: { label: '提前或过快反应', explanation: '目标出现前作答或目标出现后不到150毫秒便作答的试次。', valueUnit: 'count' },
  interruptionCount: { label: '中断试次', explanation: '切屏、失焦、窗口尺寸改变或输入计时异常影响的试次。', valueUnit: 'count' },
  timingDeviations: { label: '呈现计时偏差', explanation: '至少一个实测阶段的耗时偏离计划超过50毫秒的试次。', valueUnit: 'count' },
})
const disclaimer = '本次用箭头观察位置提示、预警和侧翼干扰下的反应。尚无本地年龄常模或经过验证的诊断界值。'
const boundary = '位置提示始终指出正确位置，结果只涉及有效提示产生的收益。单次差值容易受疲劳、练习、正确率、屏幕和输入方式影响。'
const nextStep = '先看每种条件答对了多少次，再比较用时。重复体验时保持相同档位、设备和输入方式。'
const profile = (label: string, note: string) => ({
  tier: 'PILOT' as const, profileLabel: label, participantConclusion: '这次记录展示你在不同提示下寻找目标、判断方向的过程。',
  reportCaveats: [note, boundary], showProductIndex: false,
})
const differenceKeys = comparisons.map(c => c.key + 'MeanRtDifferenceMs')
const studentKeys = [...differenceKeys, 'centralAccuracy', 'spatial_validAccuracy', 'accuracy']
const processKeys = Object.keys(metrics).filter(k => !studentKeys.includes(k))
const metricGates = Object.fromEntries(comparisons.map(c => [c.key + 'MeanRtDifferenceMs', [c.key + 'Unavailable']]))
const metricNotes = Object.fromEntries(Object.entries(metrics).map(([key, m]) => [
  key, { definition: m.explanation!, readingHint: key.endsWith('DifferenceMs') ? '结合两条件的答对次数、准确率和用时方向解读。' : '结合本条件有效试次和设备记录阅读。' },
]))

export const participantPresentations: CognitiveParticipantPresentationV1[] = [{
  schemaVersion: 1, testType: 'ant', engineVersion: '2.0.0', scoringVersion: '2.0.0',
  presentationVersion: '3.0.0', title: '注意网络测验（箭头版）', metrics,
  protocols: {
    experience: profile('体验版', '48个试次，每种条件组合只出现一次。'),
    standard: profile('正式版', '96个试次，每种条件组合重复两次。'),
    research: profile('研究版', '三组各96个试次。组间休息，疲劳和练习可能影响后续组。'),
  },
  hiddenMetrics: [], singleHiddenMetrics: [], disclaimer, practicalTips: [nextStep], suppressTips: false,
  reportReading: {
    version: '3.0.0', title: '提示出现后，你怎样找到箭头', introduction: '箭头出现在十字上方或下方。有时星号提前指出位置，有时只提醒你准备，另一些时候完全没有提示。',
    summary: { template: '这次共完成 {scheduledTrials} 次正式判断，其中 {validTrials} 次符合计时与作答要求，有效判断的正确率为 {accuracy}。', metricKeys: ['scheduledTrials', 'validTrials', 'accuracy'] },
    studentMetricKeys: studentKeys, processMetricKeys: processKeys, withholdFlags: ['noUsableTrials'], metricGates, nextStep,
    chart: { kind: 'metrics', metricKeys: ['noneAccuracy', 'doubleAccuracy', 'centralAccuracy', 'spatial_validAccuracy'] },
    popular: {
      conceptTitle: '星号提供了什么信息', concept: '上下两颗星表示快准备好，单颗出现在上方或下方时还会告诉你去哪一行看。选择始终由那一行正中间的箭头决定。',
      takeaway: '报告比较答对时的平均用时，同时列出正确率，方便观察你是否在一种条件下更快却更容易出错。',
      exampleTitle: '看一次反向箭头', example: '上方闪星后，上方出现 → → ← → →。这次应选左，因为中央箭头朝左。', scene: 'signal',
      frames: [{ title: '先注视', text: '目光放在中央十字。' }, { title: '看提示', text: '星号可能给出位置，也可能只预告目标。' }, { title: '判断方向', text: '找到箭头行，只按中间箭头的方向。' }],
      boundary, metricHelp: Object.fromEntries(studentKeys.map(key => [key, { label: metrics[key].label, explanation: metrics[key].explanation! }])),
    },
    professional: {
      construct: '有效空间线索的定向收益，辅以预警收益和侧翼冲突代价。',
      procedure: '四种提示、三种侧翼、上下位置和左右方向完全交叉。预提示注视400至1599毫秒，提示100毫秒，间隔400毫秒，作答窗口1700毫秒。每次正式试次计划4000毫秒。',
      interpretation: '使用有效正确试次的算术平均数，保留正负号。每一侧至少75%计划试次有效，正确试次达到该侧计划数的一半且至少4个；总体正确率超过50%且输入方式一致。条件达不到门槛时单独隐藏其用时及相应差值。',
      confounders: ['应答速度与准确性权衡、提前反应与漏答。', '浏览器软件时间、显示延迟和手部运动速度。', '学龄参与者对左右方向及箭头的理解、题量、疲劳与练习。'],
      metricNotes, configFields: [{ key: 'totalTrials', label: '正式试次数' }, { key: 'stimulusSetVersion', label: '刺激版本' }],
    },
  },
}]
