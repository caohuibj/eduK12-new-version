import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { metricInfo, rateKeys, countKeys, disclaimer } from './metric-info'
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'beliefaccess',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title: '错误信念与知识可及性',
    metrics: metricInfo,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    experienceHeadline: 'controlledCount',
    disclaimer,
    suppressTips: false,
    protocols: {},
    practicalTips: ['读短故事时，轮流说说不同人物知道哪些线索。'],
    reportReading: {
      version: '3.0.0',
      title: '错误信念与知识可及性',
      introduction:
        '先判断人物能知道什么，再核对实际情况和人物经历。只有后两问都答对的故事，才用于解释第一问。',
      summary: {
        template:
          '本次安排 {scheduledCount} 个故事，事实判断选对 {factCorrect}/{factCount}，关键经历选对 {memoryCorrect}/{memoryCount}。两项控制都通过且回答观点的有 {controlledCount} 题，其中 {controlledCorrect} 题观点选对。有 {controlFailedCount} 个故事因控制问题未通过而排除。',
        metricKeys: [
          'scheduledCount',
          'factCorrect',
          'factCount',
          'memoryCorrect',
          'memoryCount',
          'controlledCount',
          'controlledCorrect',
          'controlFailedCount',
        ],
      },
      studentMetricKeys: [
        'controlledCount',
        'controlledCorrect',
        'controlledAccuracy',
        'controlFailedCount',
        'falseBeliefCount',
        'falseBeliefAccuracy',
        'accessCount',
        'accessAccuracy',
      ],
      processMetricKeys: countKeys,
      withholdFlags: ['noValid'],
      metricGates: Object.fromEntries(rateKeys.map((k) => [k, ['noValid']])),
      illustration: 'rules',
      chart: { kind: 'metrics', metricKeys: rateKeys },
      nextStep: '可以给故事人物画出一张“谁知道什么”的图。',
      popular: {
        conceptTitle: '每个人都知道同一件事吗？',
        concept: '在获得或未获得信息时区分事实、人物信念与他人对该信念的推断。',
        takeaway:
          '先判断人物能知道什么，再核对实际情况和人物经历。只有后两问都答对的故事，才用于解释第一问。',
        exampleTitle: '生活中的另一个例子',
        example:
          '两人同时看见放进抽屉的本子，就有相同的位置消息。如果只告诉了其中一人，另一人能知道的情况会改变。',
        scene: 'rules',
        frames: [
          { title: '读故事', text: '留意有哪些人物。' },
          { title: '看消息', text: '回想每个人看见或听见过什么。' },
          { title: '分清视角', text: '把人物想法和实际情况分开。' },
        ],
        boundary: disclaimer,
        metricHelp: metricInfo,
      },
      professional: {
        construct: '在获得或未获得信息时区分事实、人物信念与他人对该信念的推断。',
        procedure:
          '故事先整段呈现，读完后收起。各题依次锁定观点、现实及关键经历；低龄侧重一阶错误信念及直接/间接信息获得，高龄含二阶推断。',
        interpretation:
          '任一控制错误或缺答则整条观点从观点正确率中排除，不能据此判人物推断错误。零可解释题撤下观点结果。各年级材料的原始比例不能互作常模。',
        confounders: [
          '尚未完成分龄儿童认知访谈、信度与效度研究或年龄常模。',
          '低年级可能受识字与记忆负荷影响。高年级题包含对他人信念的再推断，两组材料未经等值研究。',
          '个人在故事中的选择不能用于判断共情、社交能力或临床状况。',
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
