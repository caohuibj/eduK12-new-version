import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { metricInfo } from './definitions'
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'orthographicposition',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title: '汉字部件位置判断',
    metrics: metricInfo,
    experienceHeadline: 'validCount',
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    practicalTips: ['当相应题数为0时，该条件正确率或误接纳率留空。先看分母，再比较两种结构。'],
    disclaimer:
      '题目只涉及八种部件在常见左右或上下两部件字中的位置。字形学习、阅读经验和视觉辨认都会影响本次记录。',
    suppressTips: false,
    protocols: {
      experience: {
        tier: 'PILOT',
        profileLabel: '简短体验',
        participantConclusion:
          '看一个用笔画拼出来的拟字，判断熟悉部件的位置是否符合现代常用简化汉字的构形习惯。',
        reportCaveats: ['本次安排8道正式题。'],
        showProductIndex: false,
      },
      standard: {
        tier: 'PILOT',
        profileLabel: '标准测验',
        participantConclusion:
          '看一个用笔画拼出来的拟字，判断熟悉部件的位置是否符合现代常用简化汉字的构形习惯。',
        reportCaveats: ['本次安排16道正式题。'],
        showProductIndex: false,
      },
      research: {
        tier: 'PILOT',
        profileLabel: '科研长程测验',
        participantConclusion:
          '看一个用笔画拼出来的拟字，判断熟悉部件的位置是否符合现代常用简化汉字的构形习惯。',
        reportCaveats: ['本次安排24道正式题。'],
        showProductIndex: false,
      },
    },
    reportReading: {
      version: '3.0.0',
      title: '汉字部件位置判断',
      introduction: '看一个用笔画拼出来的拟字，判断熟悉部件的位置是否符合现代常用简化汉字的构形习惯。',
      summary: {
        template:
          '本次完成 {validCount} 道判断，左右结构选对 {horizontalCorrect}/{horizontalCount}，上下结构选对 {verticalCorrect}/{verticalCount}。在 {illegalCount} 道位置不合适的有效题中，有 {illegalAccepted} 道被判为合适。',
        metricKeys: [
          'validCount',
          'horizontalCorrect',
          'horizontalCount',
          'verticalCorrect',
          'verticalCount',
          'illegalCount',
          'illegalAccepted',
        ],
      },
      studentMetricKeys: [
        'validCount',
        'horizontalAccuracy',
        'verticalAccuracy',
        'illegalAcceptanceRate',
        'horizontalCount',
        'horizontalCorrect',
        'verticalCount',
        'verticalCorrect',
        'illegalCount',
        'illegalAccepted',
      ],
      processMetricKeys: [],
      withholdFlags: ['noValid'],
      metricGates: {},
      nextStep: '当相应题数为0时，该条件正确率或误接纳率留空。先看分母，再比较两种结构。',
      chart: { kind: 'metrics', metricKeys: ['horizontalAccuracy', 'verticalAccuracy'] },
      illustration: 'rules',
      popular: {
        conceptTitle: '这个任务观察什么？',
        concept: '对汉字部件位置规则的认识。',
        takeaway: '当相应题数为0时，该条件正确率或误接纳率留空。先看分母，再比较两种结构。',
        exampleTitle: '练习里怎样想',
        example: '例如“河”中的三点水在左边。即使完整图形从没见过，也可以观察三点水放在哪里。',
        scene: 'rules',
        frames: [
          {
            title: '观察',
            text: '看一个用笔画拼出来的拟字，判断熟悉部件的位置是否符合现代常用简化汉字的构形习惯。',
          },
          { title: '判断', text: '没有时间限制。每题选「位置合适」或「位置不合适」。' },
          {
            title: '读报告',
            text: '当相应题数为0时，该条件正确率或误接纳率留空。先看分母，再比较两种结构。',
          },
        ],
        boundary:
          '题目只涉及八种部件在常见左右或上下两部件字中的位置。字形学习、阅读经验和视觉辨认都会影响本次记录。',
        metricHelp: metricInfo,
      },
      professional: {
        construct: '对汉字部件位置规则的认识',
        procedure:
          '用原创拟字判断限定部件的常见位置，按左右、上下结构报告有效正确率，并以实际位置不合适题数为分母计算误接纳。4道独立练习涵盖左右、上下和两种回答。整轮全部正确后通过，最多三轮，通过后开始正式测验。',
        interpretation:
          '题目只涉及八种部件在常见左右或上下两部件字中的位置。字形学习、阅读经验和视觉辨认都会影响本次记录。',
        confounders: ['受教育文字体系', '汉字识字量', '视觉辨认与规则理解'],
        metricNotes: Object.fromEntries(
          Object.entries(metricInfo).map(([k, m]) => [
            k,
            { definition: m.explanation, readingHint: '连同该条件的实际有效题数阅读。' },
          ]),
        ),
        configFields: [{ key: 'totalTrials', label: '计划正式题数' }],
      },
    },
  },
]
