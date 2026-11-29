import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { metricInfo, rateKeys, countKeys } from './metric-info'
const disclaimer = '每类题数有限，家里常用的语言、学拼音的经历和设备音量都可能影响这一次的结果。'
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'mandarinphonology',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title: '普通话音韵意识',
    metrics: metricInfo,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    experienceHeadline: 'validCount',
    disclaimer,
    suppressTips: false,
    practicalTips: ['看每一类听清并作答了几道，再看选对了几道。'],
    protocols: {},
    reportReading: {
      version: '3.0.0',
      title: '三个声音，哪里不同？',
      introduction: '听三个音节，在指定的方面找出不同的一项。报告分别描述你听声母、韵母和声调的记录。',
      summary: {
        template:
          '本次听清并回答 {validCount} 道题。选对数与有效题数分别为：韵母 {rimeCorrect}/{rimeCount}，声调 {toneCorrect}/{toneCount}，声母 {onsetCorrect}/{onsetCount}。分母为0表示该类没有有效作答。',
        metricKeys: ['validCount', ...countKeys],
      },
      studentMetricKeys: ['validCount', ...rateKeys, ...countKeys],
      processMetricKeys: ['replayCount'],
      withholdFlags: ['noValid'],
      metricGates: {},
      illustration: 'signal',
      nextStep: '可以和老师一起慢慢说几个熟悉的词，听听它们的开头、韵母和声调。',
      chart: { kind: 'metrics', metricKeys: rateKeys },
      popular: {
        conceptTitle: '一个字音里可以听到什么？',
        concept: '听开头、韵母或声音高低的走向，都需要把注意放在字音的一部分。',
        takeaway: '三种听法各有一份记录。',
        exampleTitle: '说一说名字',
        example: '把熟悉的人名慢慢说出来，听每个字的开头，再听声音的高低变化。',
        scene: 'signal',
        frames: [
          { title: '听清楚', text: '先听三个音节。' },
          { title: '比较', text: '按题目指定的特征听一听。' },
          { title: '找不同', text: '选择第一、第二或第三个位置。' },
        ],
        boundary: disclaimer,
        metricHelp: metricInfo,
      },
      professional: {
        construct: '普通话音节层面的声母、韵母和词汇声调意识。',
        procedure:
          '同一合成说话人先提示应听的特征，停顿后播放三个音节（音节间隔400毫秒），以三选异项作答；每道正式题可完整重听一次。',
        interpretation: '使用各条件真实有效分母，结合教学与家庭语言背景。未建立常模或阅读障碍筛查阈值。',
        confounders: ['早期普通话接触和方言差异', '拼音教学经验、记忆负荷、合成声音和设备音量'],
        metricNotes: Object.fromEntries(
          Object.entries(metricInfo).map(([k, m]) => [
            k,
            { definition: m.explanation, readingHint: '与该条件的有效题数一起阅读。' },
          ]),
        ),
        configFields: [{ key: 'totalTrials', label: '正式题数' }],
      },
    },
  },
]
