import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, unit, explanation]) => [
    k,
    { label, ...(unit === 'score' ? { displayUnit: '分' } : { valueUnit: unit }), explanation },
  ]),
)
const title = '图序引导中文短文写作',
  question = '图序短文写出了哪些事件和联系？',
  construct = '根据原创图序独立写作，按内容、组织与表达评分，保留手写或键入方式。',
  disclaimer =
    '两位评分人以去标识作品按锚点独立判定，由负责主试录入。语言接触、输入方式和评分者判断会影响结果；模拟样例仅验证流程，尚无真实评分者信度或年龄常模。',
  nextStep = '结合每个维度可用作品、两份独立评分的分歧和作答方式阅读。'
function profile(profileLabel: string, n: number) {
  return {
    tier: 'PILOT' as const,
    profileLabel,
    showProductIndex: false,
    participantConclusion: construct,
    reportCaveats: ['本档共' + n + '份正式材料。', disclaimer],
  }
}
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'picturewriting',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title,
    metrics,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    disclaimer,
    practicalTips: [nextStep],
    suppressTips: false,
    protocols: {
      experience: profile('体验版', 1),
      standard: profile('标准版', 2),
      research: profile('科研版', 3),
    },
    reportReading: {
      version: '3.0.0',
      title: question,
      introduction: '让学生根据四幅图独立写一段话。可手写或键入，录入时保留原字词、句子和标点。',
      summary: {
        template: '本次有 {rated} 份双评作品，{compared} 对可比评分，{disputed} 对需复核。',
        metricKeys: ['rated', 'compared', 'disputed'],
      },
      studentMetricKeys: primary,
      processMetricKeys: Object.keys(metrics).filter((k) => !primary.includes(k)),
      withholdFlags: ['noValid'],
      metricGates: {},
      nextStep,
      popular: {
        conceptTitle: question,
        concept: construct,
        takeaway: nextStep,
        exampleTitle: '作答示例',
        example: '先看练习图，写出一句说明发生了什么的话。主试可以说明操作。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '让学生根据四幅图独立写一段话。可手写或键入，录入时保留原字词、句子和标点。',
          },
          { title: '实际作答', text: '先看练习图，写出一句说明发生了什么的话。主试可以说明操作。' },
          { title: '查看表现', text: nextStep },
        ],
        boundary: disclaimer,
        metricHelp: Object.fromEntries(
          primary.map((k) => [k, { label: metrics[k].label, explanation: metrics[k].explanation }]),
        ),
      },
      professional: {
        construct,
        procedure:
          '根据原创图序独立写作，按内容、组织与表达评分，保留手写或键入方式。两份评分单各用独立匿名代码，相差超过 1 分的维度单列供复核。',
        interpretation: nextStep,
        confounders: [disclaimer, '材料中断或没有作品时单列；分歧超出约定范围的维度不计平均。'],
        metricNotes: Object.fromEntries(
          rows.map(([k, , , definition]) => [k, { definition, readingHint: nextStep }]),
        ),
        configFields: [
          { key: 'totalTrials', label: '正式材料数' },
          { key: 'stimulusSetVersion', label: '材料版本' },
        ],
      },
    },
  },
]
