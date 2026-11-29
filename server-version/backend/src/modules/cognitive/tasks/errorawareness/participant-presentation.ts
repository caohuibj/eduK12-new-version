import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { rows, primary } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([key, label, valueUnit, explanation]) => [key, { label, valueUnit, explanation }]),
)
const nextStep = '先看实际错误和正确各有几次，再结合错误觉察和误报两项阅读。',
  disclaimer =
    '错误发生率、对按键的熟悉程度及倾向报告错误的程度影响结果。试测显示下限为每类4次机会，尚待儿童分龄试测及信度研究。',
  title = '反馈前错误觉察',
  question = '刚按错时，自己察觉到了吗？',
  construct = '实际方向错误发生后，观察学生能否在外部反馈前觉察，同时记录误把正确选择当成错误的次数。'
function profile(profileLabel: string, n: number) {
  return {
    tier: 'PILOT' as const,
    profileLabel,
    showProductIndex: false,
    participantConclusion: construct,
    reportCaveats: ['本档共' + n + '题。', disclaimer],
  }
}
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'errorawareness',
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
      experience: profile('体验版', 32),
      standard: profile('标准版', 96),
      research: profile('科研版', 192),
    },
    reportReading: {
      version: '3.0.0',
      title: question,
      introduction:
        '先限时判断中央箭头方向，再在4秒内判断刚才选错、选对或不能确定。正式阶段不显示答案；未选方向直接进入下一题。',
      summary: {
        template:
          '本次有 {errorCount} 次实际方向错误，明确觉察到 {detectedErrors} 次；正确选择被误标 {falseAlarms} 次。',
        metricKeys: ['errorCount', 'detectedErrors', 'falseAlarms'],
      },
      studentMetricKeys: primary,
      processMetricKeys: Object.keys(metrics).filter((k) => !primary.includes(k)),
      withholdFlags: ['noUsableResponses'],
      metricGates: {},
      nextStep,
      popular: {
        conceptTitle: question,
        concept: construct,
        takeaway: nextStep,
        exampleTitle: '中央箭头示例',
        example: '中间箭头向左，却按了右键；在看到外部评价前报告刚才可能选错。',
        scene: 'signal',
        frames: [
          {
            title: '选方向',
            text: '判断中央箭头。',
          },
          {
            title: '回想刚才',
            text: '在看到任何对错反馈前作出判断。',
          },
          {
            title: '核对错误与误报',
            text: '分别看实际答错和答对时的判断。',
          },
        ],
        boundary: disclaimer,
        metricHelp: Object.fromEntries(
          primary.map((k) => [k, { label: metrics[k].label, explanation: metrics[k].explanation }]),
        ),
      },
      professional: {
        construct,
        procedure:
          '先限时判断中央箭头方向，再在4秒内判断刚才选错、选对或不能确定。正式阶段不显示答案；未选方向直接进入下一题。',
        interpretation:
          '对实际错误和实际正确分别计数。明确表示不能确定归为没有标记错误；判断屏延迟超过250毫秒、超时或中断的判断另计。每类实际机会至少4次才显示相应比率。',
        confounders: [disclaimer, '设备显示、输入方式及对规则的理解影响方向选择。'],
        metricNotes: Object.fromEntries(
          rows.map(([k, , , definition]) => [k, { definition, readingHint: nextStep }]),
        ),
        configFields: [
          { key: 'totalTrials', label: '正式题数' },
          { key: 'stimulusSetVersion', label: '箭头协议版本' },
        ],
      },
    },
  },
]
