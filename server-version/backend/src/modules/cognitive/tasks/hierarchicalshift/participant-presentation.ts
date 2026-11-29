import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { indicators } from './definitions'
const metrics = Object.fromEntries(
  indicators.map(([k, label, valueUnit, explanation]) => [k, { label, valueUnit, explanation }]),
)
const main = ['toGlobalCostMs', 'toLocalCostMs', 'globalSwitchAccuracy', 'localSwitchAccuracy']
const disclaimer = '本次任务尚未建立分龄常模，单次用时差不能判定学生的注意能力。'
const nextStep = '先看两个方向各有几道可比较的题及其正确率，再看条件充足时的用时差。'
const profile = (profileLabel: string, n: number) => ({
  tier: 'PILOT' as const,
  profileLabel,
  showProductIndex: false,
  participantConclusion: '分别观察回到整体和转向细节的表现。',
  reportCaveats: ['本档有' + n + '组，每组第一题只建立前一层级。', disclaimer],
})
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'hierarchicalshift',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title: '整体与局部目标交替搜索',
    metrics,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    disclaimer,
    practicalTips: [nextStep],
    suppressTips: false,
    protocols: {
      experience: profile('体验版', 1),
      standard: profile('正式版', 2),
      research: profile('研究版', 3),
    },
    reportReading: {
      version: '3.0.0',
      title: '从整体转向细节，或从细节回到整体',
      introduction: '每题按提示判断整体轮廓或组成它的小形状。两种判断始终使用相同的圆方按键。',
      summary: {
        template:
          '在可以比较的题目里，转向整体有 {globalSwitchValid} 题，其中答对 {globalSwitchCorrect} 题；转向局部有 {localSwitchValid} 题，其中答对 {localSwitchCorrect} 题。',
        metricKeys: ['globalSwitchValid', 'globalSwitchCorrect', 'localSwitchValid', 'localSwitchCorrect'],
      },
      studentMetricKeys: main,
      processMetricKeys: Object.keys(metrics).filter((k) => !main.includes(k)),
      withholdFlags: ['noUsable'],
      metricGates: {},
      nextStep,
      chart: {
        kind: 'metrics',
        metricKeys: [
          'globalSwitchAccuracy',
          'globalRepeatAccuracy',
          'localSwitchAccuracy',
          'localRepeatAccuracy',
        ],
      },
      popular: {
        conceptTitle: '同一幅图有两个层次',
        concept: '许多小圆可以排成一个大方形。同一幅图，看整体与看细节可能得到不同答案。',
        takeaway: '先看是否选对，再看转向某个层级时比连续看该层级多花了多少时间。',
        exampleTitle: '按提示换观察层次',
        example: '上题看摆成的轮廓，这一题看组成图形的小块。即使看的是不同层级，两次也可能按同一个键。',
        scene: 'rules',
        frames: [
          { title: '读提示', text: '这题看大轮廓或小形状。' },
          { title: '辨形状', text: '只按被提示的层级判断圆方。' },
          { title: '比较', text: '分别对照重复和转换的表现。' },
        ],
        boundary: disclaimer,
        metricHelp: Object.fromEntries(
          main.map((k) => [k, { label: metrics[k].label, explanation: metrics[k].explanation }]),
        ),
      },
      professional: {
        construct: '在反应规则恒定时转换对整体或局部层级的注意。',
        procedure:
          '每组首题建立前序，随后16题遍历层级和要求反应的所有相邻组合。各层级转换及按键重复条件内，整体局部形状一致与不一致各半。提示400毫秒，正式反应窗2秒。',
        interpretation:
          '每个方向分别用同一目的层级的重复条件作对照。在按键重复、改变两层内先算正确反应时中位数差，再等权平均。正数表示切换较慢。每个比较格至少2条同类输入的正确用时。前一题未有效答对时无法确认来源层级，应排除本题比较。',
        confounders: [
          '阅读层级提示、图形视角、显著性和设备时序。',
          '正式短档的差值会受到单个试次影响。',
          '误答后的调整、手指与设备的操作方式。',
        ],
        metricNotes: Object.fromEntries(
          indicators.map(([k, , , definition]) => [
            k,
            { definition, readingHint: '同读该方向的分母、正确数及质量标记。' },
          ]),
        ),
        configFields: [{ key: 'totalTrials', label: '含各组首题的正式题数' }],
      },
    },
  },
]
