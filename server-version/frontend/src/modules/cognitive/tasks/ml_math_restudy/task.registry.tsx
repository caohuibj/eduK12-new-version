import type { CognitiveFrontendRegistryEntry } from '../../registry'

const title = '数学重学选择与表现变化'

export const entry: CognitiveFrontendRegistryEntry = {
  testType: 'ml_math_restudy', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  name: title, completionMode: 'task',
  RunnerComponent: () => <p role="alert">请从学校分配的数学学习支持任务进入。</p>,
  readiness: { category: 'staged', inputs: ['keyboard', 'pointer'], orientation: 'any', globalKeyboardCapture: false,
    resumeDisposition: 'trial-boundary-safe', resumeReason: '两轮之间可以休息。学习卡中断后保留已完成的作答。', frozenMediaSlots: ['instruction', 'example', 'stimulus'] },
  metricDefinitions: [], reportDefinition: {
    title, headlineMetric: 'selfPairedGainPp', summaryMetrics: ['selfPairedGainPp', 'assignedPairedGainPp', 'gainDifferencePp'], showProductIndex: false,
  },
}
