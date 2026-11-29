import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { binKeys, metricInfo } from './metric-info'
const title = '知觉判断与信心'
const introduction = '每一题先判断条纹在左边还是右边，再选自己的把握程度。把同一道题的选择与信心对在一起，就能看看自己在不同把握下各选对了多少。'
const disclaimer = '1 到 4 档只表示把握从低到高。每一档的正确率都取决于这一档有多少题，少数几题容易波动。'
export const participantPresentations: CognitiveParticipantPresentationV1[] = [{
  schemaVersion: 1, testType: 'perceptual-confidence', engineVersion: '1.0.0', scoringVersion: '1.0.0', presentationVersion: '3.0.0',
  title, metrics: metricInfo, hiddenMetrics: [], singleHiddenMetrics: [], experienceHeadline: 'pairedCount',
  protocols: {
    experience: { tier: 'PILOT', profileLabel: '简短体验', participantConclusion: '本次用12道题练习对照判断与把握。', reportCaveats: ['每种侧别和信号强度只有2道正式题，分档比较容易受单题影响。'], showProductIndex: false },
    standard: { tier: 'PILOT', profileLabel: '标准测验', participantConclusion: '本次用60道题观察你在不同把握下的判断。', reportCaveats: ['不同信心档的回答量由自己选择，比较时请查看各档题数。'], showProductIndex: false },
    research: { tier: 'PILOT', profileLabel: '科研长程测验', participantConclusion: '本次分5组记录判断与把握，每组60道题。', reportCaveats: ['题量增加，疲劳和练习都可能改变作答；尚无中文学生人群常模。'], showProductIndex: false },
  }, disclaimer, suppressTips: false, practicalTips: ['先看每一档有几题，再看选对的比例。'],
  reportReading: {
    version: '3.0.0', title: '觉得有把握时，你选对了多少？', introduction,
    summary: { template: '本次有 {pairedCount} 道完整配对。按把握由低到高，各档选对数/配对数依次为 ' + [1, 2, 3, 4].map(n => n + '档 {confidence' + n + 'Correct}/{confidence' + n + 'Count}').join('、') + '。分母为0表示该档没有作答。',
      metricKeys: ['pairedCount', ...binKeys.filter(key => !key.endsWith('Accuracy'))] },
    studentMetricKeys: ['pairedCount', 'judgmentAccuracy', 'judgedCount', ...binKeys], processMetricKeys: ['judgedCount', 'judgmentAccuracy'],
    withholdFlags: ['noPairs'], metricGates: {}, nextStep: '先看看最常用的是哪一档，再对照这一档的正确率。某一档没有配对时，该档正确率留空。',
    chart: { kind: 'metrics', metricKeys: binKeys.filter(key => key.endsWith('Accuracy')) }, illustration: 'signal',
    popular: { conceptTitle: '把握和答对是一回事吗？', concept: introduction, takeaway: '同一档把握里，可能既有选对的题，也有选错的题。',
      exampleTitle: '认出远处的同学时', example: '你可能觉得像某位同学，又不太确定。靠近后，便能把先前的把握和实际结果对照。',
      scene: 'signal', frames: [{ title: '找条纹', text: '观察短暂出现的左右图案。' }, { title: '判断位置', text: '选出出现竖条纹的一侧。' }, { title: '报告把握', text: '从1至4选一档。' }],
      boundary: disclaimer, metricHelp: metricInfo },
    professional: { construct: '知觉决策后的序数信心判断。', procedure: '12、60或300题，左右侧与4%、10%、20%信号混合权重在区组内均衡。先做4道更清晰的练习。',
      interpretation: '按信心档次报告实际配对数与条件正确率。档次没有概率刻度，也不提供个体能力等级。', confounders: ['显示条件和视距', '练习和疲劳', '各档样本量'],
      metricNotes: Object.fromEntries(Object.entries(metricInfo).map(([key, m]) => [key, { definition: m.explanation, readingHint: '按本次实际有效题数阅读。' }])),
      configFields: [{ key: 'totalTrials', label: '计划正式题数' }] },
  },
}]
