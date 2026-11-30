import type { CognitiveFrontendRegistryEntry } from '../../registry'

const title = '数学错误后的继续尝试'

export const entry: CognitiveFrontendRegistryEntry = {
  testType: 'ml_math_reengage', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  name: title, completionMode: 'task',
  RunnerComponent: () => <p role="alert">请从学校分配的数学学习支持任务进入。</p>,
  readiness: { category: 'staged', inputs: ['keyboard', 'pointer'], orientation: 'any', globalKeyboardCapture: false,
    resumeDisposition: 'trial-boundary-safe', resumeReason: '保留已确认的作答与继续选择。', frozenMediaSlots: ['instruction', 'example', 'stimulus'] },
  metricDefinitions: [], reportDefinition: {
    title, headlineMetric: 'errorOpportunities', summaryMetrics: ['errorOpportunities', 'reengaged', 'reengageRate'], showProductIndex: false,
  },
}
