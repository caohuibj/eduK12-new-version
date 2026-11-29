import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { metricInfo } from './definitions'
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'fragmentedobjects',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title: '不完整物体辨认',
    experienceHeadline: 'validCount',
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    practicalTips: ['先看补全图认出了几张，再读首次认出的级别。结合另外一组整图的命名情况理解结果。'],
    disclaimer:
      '物品熟悉度、称呼、文字输入和可见线索都会影响成绩。级别为本题本的有序等级，尚缺儿童试测、常模与诊断效度。',
    suppressTips: false,
    protocols: {
      experience: {
        tier: 'PILOT',
        profileLabel: '简短体验',
        participantConclusion:
          '同一物体的线索分四级逐渐补全，记录第一次独立命名成功的级别，并用首次出现的其他整图观察命名表现。',
        reportCaveats: ['正式作答有4张补全图和2张独立整图。'],
        showProductIndex: false,
      },
      standard: {
        tier: 'PILOT',
        profileLabel: '标准测验',
        participantConclusion:
          '同一物体的线索分四级逐渐补全，记录第一次独立命名成功的级别，并用首次出现的其他整图观察命名表现。',
        reportCaveats: ['正式作答有8张补全图和4张独立整图。'],
        showProductIndex: false,
      },
      research: {
        tier: 'PILOT',
        profileLabel: '科研长程测验',
        participantConclusion:
          '同一物体的线索分四级逐渐补全，记录第一次独立命名成功的级别，并用首次出现的其他整图观察命名表现。',
        reportCaveats: ['正式作答有12张补全图和6张独立整图。'],
        showProductIndex: false,
      },
    },
    reportReading: {
      version: '3.0.0',
      title: '不完整物体辨认',
      introduction:
        '同一物体的线索分四级逐渐补全，记录第一次独立命名成功的级别，并用首次出现的其他整图观察命名表现。',
      summary: {
        template:
          '补全图中，{fragmentCount} 张完成了作答，{recognizedCount} 张在逐步呈现中认出，{unrecognizedCount} 张直到完整仍未认出。另一组整图中，{wholeCount} 张有作答，{wholeCorrect} 张命名正确。',
        metricKeys: ['fragmentCount', 'recognizedCount', 'unrecognizedCount', 'wholeCount', 'wholeCorrect'],
      },
      studentMetricKeys: [
        'recognizedCount',
        'medianFirstLevel',
        'wholeAccuracy',
        'fragmentCount',
        'unrecognizedCount',
        'wholeCorrect',
        'wholeCount',
        'firstAt1',
        'firstAt2',
        'firstAt3',
        'firstAt4',
      ],
      processMetricKeys: ['verbatimCount'],
      withholdFlags: ['noValid'],
      metricGates: {},
      nextStep: '先看补全图认出了几张，再读首次认出的级别。结合另外一组整图的命名情况理解结果。',
      chart: {
        kind: 'metrics',
        metricKeys: ['firstAt1', 'firstAt2', 'firstAt3', 'firstAt4', 'unrecognizedCount'],
      },
      illustration: 'rules',
      popular: {
        conceptTitle: '怎样从线条认出物体？',
        concept:
          '同一物体的线索分四级逐渐补全，记录第一次独立命名成功的级别，并用首次出现的其他整图观察命名表现。',
        takeaway: '先看补全图认出了几张，再读首次认出的级别。结合另外一组整图的命名情况理解结果。',
        exampleTitle: '蘑菇的例子',
        example: '起先可能只看见几条弧线；补出菇盖和菇柄时，你就能把它叫作蘑菇。',
        scene: 'rules',
        frames: [
          { title: '先观察', text: '同一张图每次都比刚才多一点。' },
          { title: '想到再命名', text: '看到什么，就输入它的中文名称。' },
          { title: '看完整的图', text: '最后另有几张新图，直接看整图命名。' },
        ],
        boundary:
          '物品熟悉度、称呼、文字输入和可见线索都会影响成绩。级别为本题本的有序等级，尚缺儿童试测、常模与诊断效度。',
        metricHelp: metricInfo,
      },
      professional: {
        construct: '逐级物体识别与独立整图命名',
        procedure:
          '每3项由同一材料组三件物品分配两图逐级、一图直接完整。各档分别4+2、8+4、12+6。未见整图置后，练习图另取。逐级用同一组嵌套窗口显示第1至4级。每级最多一次自由命名，命中即停。',
        interpretation:
          '先看可用题数、未认出数和逐级分布。中位数仅包括成功命名的题。独立整图低正确率可能与词汇和输入有关。各图片的相同步数尚未经验等值。',
        confounders: ['词表覆盖和方言称呼', '物体熟悉程度与看图经验', '视力和屏幕尺寸', '拼写或照录差异'],
        metricNotes: Object.fromEntries(
          Object.entries(metricInfo).map(([k, m]) => [
            k,
            { definition: m.explanation, readingHint: '结合本条件有效图数与完整后仍未认出数阅读。' },
          ]),
        ),
        configFields: [{ key: 'totalTrials', label: '正式图数' }],
      },
    },
    metrics: metricInfo,
  },
]
