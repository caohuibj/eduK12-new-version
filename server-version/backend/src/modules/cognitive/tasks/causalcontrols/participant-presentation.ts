import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { metricInfo, rateKeys, countKeys, disclaimer } from './metric-info'
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'causalcontrols',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title: '控制变量与因果证据判断',
    metrics: metricInfo,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    experienceHeadline: 'comparisonCount',
    disclaimer,
    suppressTips: false,
    protocols: {},
    practicalTips: ['遇到一条实验结论时，试着说出改了什么、保持了什么。'],
    reportReading: {
      version: '3.0.0',
      title: '控制变量与因果证据判断',
      introduction: '先比较实验安排，再根据另外提供的一份实验记录判断结论。两个问题的有效作答分别计数。',
      summary: {
        template:
          '本次对照选择选对 {comparisonCorrect}/{comparisonCount}，独立证据结论选对 {conclusionCorrect}/{conclusionCount}。请分别看两个分母。',
        metricKeys: ['comparisonCorrect', 'comparisonCount', 'conclusionCorrect', 'conclusionCount'],
      },
      studentMetricKeys: [
        'comparisonCorrect',
        'comparisonCount',
        'comparisonAccuracy',
        'conclusionCorrect',
        'conclusionCount',
        'conclusionAccuracy',
      ],
      processMetricKeys: countKeys,
      withholdFlags: ['noValid'],
      metricGates: Object.fromEntries(rateKeys.map((k) => [k, ['noValid']])),
      illustration: 'rules',
      chart: { kind: 'metrics', metricKeys: rateKeys },
      nextStep: '比较一次生活小观察时，想想还有什么条件一起变了。',
      popular: {
        conceptTitle: '怎样让两组比较更公平？',
        concept: '控制变量策略与对实验性因果证据的有界解释。',
        takeaway: '先比较实验安排，再根据另外提供的一份实验记录判断结论。两个问题的有效作答分别计数。',
        exampleTitle: '生活中的另一个例子',
        example: '想看看光照时间会不会影响纸张颜色，可以用同一张纸裁成两块，安排不同的光照时间，再比较结果。',
        scene: 'rules',
        frames: [
          { title: '找因素', text: '先确定要研究什么。' },
          { title: '比对照', text: '其余条件尽量保持一致。' },
          { title: '看证据', text: '判断记录能支持多大的结论。' },
        ],
        boundary: disclaimer,
        metricHelp: metricInfo,
      },
      professional: {
        construct: '控制变量策略与对实验性因果证据的有界解释。',
        procedure:
          '三组假设装置中选择一对，其目标因素不同、另一因素相同。第二问给出独立记录，含同向结果、反例、混杂、未见差异四类。',
        interpretation:
          '各阶段有效分母独立。第二问不依赖第一问是否正确。题目假设与现实实验结果可能不同，不宜推断一般科学能力。',
        confounders: [
          '尚未完成小学三至六年级试测、跨题难度标定或年龄常模。',
          '书面理解、实验课经验和领域知识可影响作答；均为限定条件的假设记录。',
        ],
        metricNotes: Object.fromEntries(
          Object.entries(metricInfo).map(([k, v]) => [
            k,
            { definition: v.explanation, readingHint: '结合适用年级、有效分母和中断记录解释。' },
          ]),
        ),
        configFields: [
          { key: 'minimumGrade', label: '最低适用年级' },
          { key: 'maximumGrade', label: '最高适用年级' },
          { key: 'totalTrials', label: '正式情境数' },
        ],
      },
    },
  },
]
