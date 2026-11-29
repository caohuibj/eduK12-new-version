import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { indicators } from './definitions'
const metrics = Object.fromEntries(
  indicators.map(([key, label, valueUnit, explanation]) => [key, { label, valueUnit, explanation }]),
)
const main = ['hitRate', 'falseAlarmRate', 'hits', 'targets']
const disclaimer = '本次结果只描述在这一场卡片任务中记得去做的表现。尚无本地分龄常模。'
const nextStep = '先看有几次机会和几次误按，再回想自己是否记得徽记与约定动作。'
const profile = (profileLabel: string, count: number) => ({
  tier: 'PILOT' as const,
  profileLabel,
  showProductIndex: false,
  participantConclusion: '一起阅读目标命中和非目标误按。',
  reportCaveats: ['计划有' + count + '次目标机会。', disclaimer],
})
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'eventprospective',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title: '事件线索前瞻记忆',
    metrics,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    disclaimer,
    practicalTips: [nextStep],
    suppressTips: false,
    protocols: {
      experience: profile('体验版', 4),
      standard: profile('正式版', 8),
      research: profile('研究版', 12),
    },
    reportReading: {
      version: '3.0.0',
      title: '看到约定的线索时，你想起来了吗？',
      introduction: '一边给图形分类，一边在约定徽记出现时切换到特别键。',
      summary: {
        template:
          '在 {targets} 次有效目标机会中，你执行了 {hits} 次特别行动；在 {nontargets} 张其他卡中误按了 {falseAlarms} 次。',
        metricKeys: ['targets', 'hits', 'nontargets', 'falseAlarms'],
      },
      studentMetricKeys: main,
      processMetricKeys: Object.keys(metrics).filter((k) => !main.includes(k)),
      withholdFlags: ['noUsable', 'retentionInterrupted'],
      metricGates: {},
      nextStep,
      chart: { kind: 'metrics', metricKeys: ['hitRate', 'falseAlarmRate'] },
      popular: {
        conceptTitle: '记得在稍后做一件事',
        concept: '你可以记得规则，却在忙着分类时错过约定的徽记。',
        takeaway: '命中要和误按一起看。其他卡也总按特别键时，单看命中次数会误解表现。',
        exampleTitle: '遇见徽记再行动',
        example: '在学校先记下“看见收书盒时交本子”，接着忙别的事，看到收书盒时自己想起来交。',
        scene: 'signal',
        frames: [
          { title: '记下意图', text: '知道遇到什么线索要做什么。' },
          { title: '继续当前活动', text: '完成另一件事。' },
          { title: '遇到线索', text: '想起约定并执行。' },
        ],
        boundary: disclaimer,
        metricHelp: Object.fromEntries(
          main.map((k) => [k, { label: metrics[k].label, explanation: metrics[k].explanation }]),
        ),
      },
      professional: {
        construct: '事件型前瞻记忆，进行中任务中的线索识别与意图执行。',
        procedure:
          '形状分类基线后编码条件意图并通过理解题。完成四道单双数题且间隔至少8秒后，恢复分类。每八张包含两张目标卡；最后分别回顾徽记和动作。',
        interpretation:
          '有效目标和非目标分别计算命中与误按。中断卡排除，跳过保留在分母。意图阶段完全未作答时两项比例均留空。间隔中断时仅保留原始计数。非目标正确分类分别求两阶段中位数后作差。只核对进入中位数的输入方式是否一致。屏幕按钮可由鼠标或触屏操作，两者没有单独记录。结束回顾用于了解是否仍认得规则。',
        confounders: [
          '先做基线再执行意图，熟悉和疲劳也可能改变耗时。',
          '对徽记、奇偶性和按钮的熟悉程度。',
          '较高目标频率与较短间隔限制向日常遗忘的推广。',
        ],
        metricNotes: Object.fromEntries(
          indicators.map(([k, , , definition]) => [
            k,
            { definition, readingHint: '结合机会数、中断标记与结束时的规则回顾阅读。' },
          ]),
        ),
        configFields: [{ key: 'totalTrials', label: '含结束回顾的正式记录数' }],
      },
    },
  },
]
