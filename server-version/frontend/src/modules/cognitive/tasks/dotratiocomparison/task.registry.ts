import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const Runner = deferredCognitiveRunner(() => import('./DotRatioTask').then((m) => m.DotRatioTask))
export const runner: CognitiveFrontendRegistryEntry = {
  testType: 'dotratiocomparison',
  name: '双点阵数量比辨别',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  readiness: {
    category: 'fixed-trial',
    inputs: ['keyboard', 'touch', 'pointer'],
    orientation: 'any',
    globalKeyboardCapture: true,
    resumeDisposition: 'restart-required',
    resumeReason: '刺激已经呈现，重挂会改变题目熟悉度与时间。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  completionMode: 'task',
  RunnerComponent: Runner,
  prepareRunner: Runner.prepare,
  metricDefinitions: [
    { key: 'answeredCount', label: '实际选择数', displayType: 'number' },
    {
      key: 'scheduledCount',
      label: '安排题数',
      displayType: 'number',
    },
    {
      key: 'validCount',
      label: '有效呈现数',
      displayType: 'number',
    },
    {
      key: 'correctCount',
      label: '选对数',
      displayType: 'number',
    },
    {
      key: 'omissions',
      label: '有效呈现未答数',
      displayType: 'number',
    },
    {
      key: 'interruptedCount',
      label: '中断排除数',
      displayType: 'number',
    },
    {
      key: 'timingExcludedCount',
      label: '时序排除数',
      displayType: 'number',
    },
    {
      key: 'prematureCount',
      label: '抢答排除数',
      displayType: 'number',
    },
    {
      key: 'accuracy',
      label: '总正确率',
      displayType: 'percentage',
    },
    {
      key: 'medianExposureMs',
      label: '实际曝光时间中位数',
      displayType: 'ms',
    },
    {
      key: 'halfCount',
      label: '数量比 1∶2有效数',
      displayType: 'number',
    },
    {
      key: 'halfCorrect',
      label: '数量比 1∶2选对数',
      displayType: 'number',
    },
    {
      key: 'halfAccuracy',
      label: '数量比 1∶2正确率',
      displayType: 'percentage',
    },
    {
      key: 'twoThirdsCount',
      label: '数量比 2∶3有效数',
      displayType: 'number',
    },
    {
      key: 'twoThirdsCorrect',
      label: '数量比 2∶3选对数',
      displayType: 'number',
    },
    {
      key: 'twoThirdsAccuracy',
      label: '数量比 2∶3正确率',
      displayType: 'percentage',
    },
    {
      key: 'threeQuartersCount',
      label: '数量比 3∶4有效数',
      displayType: 'number',
    },
    {
      key: 'threeQuartersCorrect',
      label: '数量比 3∶4选对数',
      displayType: 'number',
    },
    {
      key: 'threeQuartersAccuracy',
      label: '数量比 3∶4正确率',
      displayType: 'percentage',
    },
    {
      key: 'sameSizeCount',
      label: '单点等大有效数',
      displayType: 'number',
    },
    {
      key: 'sameSizeCorrect',
      label: '单点等大选对数',
      displayType: 'number',
    },
    {
      key: 'sameSizeAccuracy',
      label: '单点等大正确率',
      displayType: 'percentage',
    },
    {
      key: 'sameAreaCount',
      label: '总点面积相等有效数',
      displayType: 'number',
    },
    {
      key: 'sameAreaCorrect',
      label: '总点面积相等选对数',
      displayType: 'number',
    },
    {
      key: 'sameAreaAccuracy',
      label: '总点面积相等正确率',
      displayType: 'percentage',
    },
    {
      key: 'reverseAreaCount',
      label: '多点侧总面积较小有效数',
      displayType: 'number',
    },
    {
      key: 'reverseAreaCorrect',
      label: '多点侧总面积较小选对数',
      displayType: 'number',
    },
    {
      key: 'reverseAreaAccuracy',
      label: '多点侧总面积较小正确率',
      displayType: 'percentage',
    },
    {
      key: 'largerDotsCount',
      label: '多点侧单点也较大有效数',
      displayType: 'number',
    },
    {
      key: 'largerDotsCorrect',
      label: '多点侧单点也较大选对数',
      displayType: 'number',
    },
    {
      key: 'largerDotsAccuracy',
      label: '多点侧单点也较大正确率',
      displayType: 'percentage',
    },
    {
      key: 'moreWideCount',
      label: '多点侧分布范围较宽有效数',
      displayType: 'number',
    },
    {
      key: 'moreWideCorrect',
      label: '多点侧分布范围较宽选对数',
      displayType: 'number',
    },
    {
      key: 'moreWideAccuracy',
      label: '多点侧分布范围较宽正确率',
      displayType: 'percentage',
    },
    {
      key: 'moreNarrowCount',
      label: '多点侧分布范围较窄有效数',
      displayType: 'number',
    },
    {
      key: 'moreNarrowCorrect',
      label: '多点侧分布范围较窄选对数',
      displayType: 'number',
    },
    {
      key: 'moreNarrowAccuracy',
      label: '多点侧分布范围较窄正确率',
      displayType: 'percentage',
    },
  ],
  reportDefinition: {
    title: '双点阵数量比辨别',
    headlineMetric: 'validCount',
    summaryMetrics: [
      'halfAccuracy',
      'twoThirdsAccuracy',
      'threeQuartersAccuracy',
      'reverseAreaAccuracy',
      'largerDotsAccuracy',
    ],
    showProductIndex: false,
    disclaimer:
      '按比例与视觉条件并列原始正确率和分母。连续量无法全部消除；点数密度、凸包、视觉策略和设备仍影响表现。此协议不估计个人韦伯分数。',
  },
}
