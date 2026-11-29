import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'

const runner = deferredCognitiveRunner(() => import('./AntTask').then(module => module.AntTask))
const primary = ['orientingMeanRtDifferenceMs', 'alertingMeanRtDifferenceMs', 'conflictMeanRtDifferenceMs']
export const antRegistryEntry: CognitiveFrontendRegistryEntry = {
  testType: 'ant', engineVersion: '2.0.0', scoringVersion: '2.0.0', name: '注意网络测验（箭头版）',
  RunnerComponent: runner, prepareRunner: runner.prepare, completionMode: 'task',
  readiness: {
    category: 'timed-response', inputs: ['keyboard', 'pointer', 'touch'], orientation: 'any', globalKeyboardCapture: true,
    resumeDisposition: 'restart-required', resumeReason: '中断后无法恢复线索、刺激呈现和同一时钟，需重新开始。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    ...primary.map((key, i) => ({ key, label: ['空间定向收益', '预警收益', '侧翼干扰时间差'][i], displayType: 'ms' as const, unit: 'ms' })),
    { key: 'accuracy', label: '总体正确率', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '注意网络测验（箭头版）', headlineMetric: primary[0], summaryMetrics: [...primary, 'accuracy'],
    showProductIndex: false, disclaimer: '结果描述本次箭头反应，没有本地常模或诊断界值。',
  },
}
