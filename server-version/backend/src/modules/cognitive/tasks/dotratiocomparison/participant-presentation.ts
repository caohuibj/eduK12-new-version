import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { metricInfo, primaryKeys, disclaimer } from './metric-info'
const student = [
  'correctCount',
  'validCount',
  'answeredCount',
  'accuracy',
  'halfAccuracy',
  'twoThirdsAccuracy',
  'threeQuartersAccuracy',
  'reverseAreaAccuracy',
  'largerDotsAccuracy',
  'omissions',
]
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'dotratiocomparison',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title: '双点阵数量比辨别',
    metrics: metricInfo,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    experienceHeadline: 'validCount',
    disclaimer,
    suppressTips: false,
    practicalTips: ['同时看每个数量比和面积条件的有效题数。'],
    protocols: {},
    reportReading: {
      version: '3.0.0',
      title: '双点阵数量比辨别',
      introduction: '短暂看左右两组点，点消失后选择刚才点数更多的一边。',
      summary: {
        template:
          '实际呈现合格且未中断 {validCount} 题，作出选择 {answeredCount} 题，选对 {correctCount} 题，超时未答 {omissions} 题。各数量比和视觉条件另列实际分母。',
        metricKeys: ['validCount', 'answeredCount', 'correctCount', 'omissions'],
      },
      studentMetricKeys: student,
      processMetricKeys: [
        'validCount',
        'omissions',
        'answeredCount',
        'scheduledCount',
        'interruptedCount',
        'timingExcludedCount',
        'prematureCount',
        'medianExposureMs',
        ...Object.keys(metricInfo).filter(
          (k) =>
            k.endsWith('Count') &&
            ![
              'validCount',
              'answeredCount',
              'scheduledCount',
              'interruptedCount',
              'timingExcludedCount',
              'prematureCount',
              'correctCount',
            ].includes(k),
        ),
      ],
      withholdFlags: ['noValid', 'noChoices'],
      metricGates: {},
      illustration: 'signal',
      chart: { kind: 'metrics', metricKeys: primaryKeys },
      nextStep: '比较两组日常物品时，试着留意物体的大小、距离和数目。',
      popular: {
        conceptTitle: '短呈现下非符号数量比辨别',
        concept: '短暂看左右两组点，点消失后选择刚才点数更多的一边。',
        takeaway:
          '若始终选单个点较小的一边，两边单点等大时固定选左，每个比例的8题会中5题，即62.5%。总正确率含视觉线索的贡献。请比较三个数量比和不同面积条件下的表现，并看各自的有效题数。',
        exampleTitle: '日常例子',
        example:
          '几颗大豆子可能比许多小豆子占地方。只挑小点的一边，点一样大时选左，这份材料每24题仍会碰对15题。因此要分别看点比较大或比较小时，自己判断数量的情况。',
        scene: 'signal',
        frames: [
          { title: '注视', text: '先看中央十字。' },
          { title: '看两边', text: '两组点同时出现。' },
          { title: '选较多侧', text: '点消失后，用左右按钮回答。' },
        ],
        boundary: disclaimer,
        metricHelp: metricInfo,
      },
      professional: {
        construct: '短呈现下非符号数量比辨别',
        procedure:
          '固定500毫秒注视后同时呈现两点阵约250毫秒，消失后限4秒响应。记录逐帧间隔、实际曝光、漏答和中断。交叉三种数量比、四种点大小/总面积关系及左右侧，并改变较多点阵的占据范围。',
        interpretation:
          '若始终选单个点较小的一边，两边单点等大时固定选左，每个比例的8题会中5题，即62.5%。总正确率含视觉线索的贡献。请比较三个数量比和不同面积条件下的表现，并看各自的有效题数。',
        confounders: [
          '纯数量敏锐度无法从总率单独识别，不估计个人韦伯分数。请对照单点等大、总面积相等、反向面积和多点侧更大四条件。',
          '屏幕刷新、对比度、观察距离及视觉空间策略影响表现。',
          '本地儿童试测、跨设备等值与年龄常模尚待完成。',
        ],
        metricNotes: Object.fromEntries(
          Object.entries(metricInfo).map(([k, v]) => [
            k,
            { definition: v.explanation, readingHint: '结合有效分母、材料和现场条件阅读。' },
          ]),
        ),
        configFields: [
          { key: 'presentationMs', label: '目标曝光毫秒' },
          { key: 'responseWindowMs', label: '应答时限毫秒' },
          { key: 'totalTrials', label: '题数' },
        ],
      },
    },
  },
]
