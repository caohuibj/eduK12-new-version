import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { metricInfo, primaryKeys, disclaimer } from './metric-info'
const student = [
  'validCount',
  'correctCount',
  'unansweredCount',
  'unmatchedCount',
  'recallAccuracy',
  'answeredAccuracy',
  'medianRecallMs',
  'medianEntryMs',
]
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'factrecall',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title: '一般事实线索回忆',
    metrics: metricInfo,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    experienceHeadline: 'validCount',
    disclaimer,
    suppressTips: false,
    practicalTips: ['先看哪些题有作答，再结合学过的内容看匹配情况。'],
    protocols: {},
    reportReading: {
      version: '3.0.0',
      title: '一般事实线索回忆',
      introduction: '看到简短问题，想起答案时先按键，再写下事实词或数字。',
      summary: {
        template:
          '本次可解释 {validCount} 题，其中 {correctCount} 题与可接受答案相符；主动未答 {unansweredCount} 题，输入后未匹配 {unmatchedCount} 题。',
        metricKeys: ['validCount', 'correctCount', 'unansweredCount', 'unmatchedCount'],
      },
      studentMetricKeys: student,
      processMetricKeys: Object.keys(metricInfo).filter((k) => !student.includes(k)),
      withholdFlags: ['noValid'],
      metricGates: { medianRecallMs: ['noLatency'] },
      illustration: 'sequence',
      chart: { kind: 'metrics', metricKeys: ['recallAccuracy', 'answeredAccuracy'] },
      nextStep: '可以和老师一起回顾哪些知识在课上接触过，再看自己常用的表达。',
      popular: {
        conceptTitle: '已学事实的自主线索提取',
        concept: '看到简短问题，想起答案时先按键，再写下事实词或数字。',
        takeaway:
          '每档各有12个正式问题，四类内容均衡抽取。本次比例反映题库和个人接触经验。记起时间还包含读题、决定与点击；打字时间另列。文化或课程机会不同会改变结果。',
        exampleTitle: '日常例子',
        example: '例如有人问“一年中排在第三个月的月份叫什么”，想出“三月”后再把它写下来。',
        scene: 'sequence',
        frames: [
          { title: '读问题', text: '先看清问题，不查资料。' },
          { title: '想起来', text: '心里已经有答案时按下按钮。' },
          { title: '写答案', text: '再把刚想到的答案写出来。' },
        ],
        boundary: disclaimer,
        metricHelp: metricInfo,
      },
      professional: {
        construct: '已学事实的自主线索提取',
        procedure:
          '每次按冻结年级题库呈现一道原创问题。想起后自行标记，再输入短答案。服务端只按冻结可接受词表进行保守匹配；主动未答保留。',
        interpretation:
          '每档各有12个正式问题，四类内容均衡抽取。本次比例反映题库和个人接触经验。记起时间还包含读题、决定与点击；打字时间另列。文化或课程机会不同会改变结果。',
        confounders: [
          '开放答案词表可能遗漏合理表达。当前无法根据单题推断知识缺陷。',
          '小学一至六年级分三档，材料尚待目标年级认知访谈、等值及常模研究。识字、输入法能力和课程经历影响答题。',
        ],
        metricNotes: Object.fromEntries(
          Object.entries(metricInfo).map(([k, v]) => [
            k,
            { definition: v.explanation, readingHint: '结合有效分母、材料和现场条件阅读。' },
          ]),
        ),
        configFields: [
          { key: 'minimumGrade', label: '最低年级' },
          { key: 'maximumGrade', label: '最高年级' },
          { key: 'totalTrials', label: '题数' },
        ],
      },
    },
  },
]
