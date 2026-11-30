import type { CognitiveFrontendRegistryEntry } from '../../registry'

export const entry: CognitiveFrontendRegistryEntry = {
  testType: 'ml_representation_model', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  name: '数学表征与建模', completionMode: 'task',
  RunnerComponent: () => <p role="alert">请从学校分配的数学学习支持任务进入。</p>,
  readiness: { category: 'staged', inputs: ['keyboard', 'pointer'], orientation: 'any', globalKeyboardCapture: false,
    resumeDisposition: 'trial-boundary-safe', resumeReason: '保存后继续当前题，已确认的题不会重开。', frozenMediaSlots: ['instruction', 'example', 'stimulus'] },
  metricDefinitions: [],
  reportDefinition: { title: '数学表征与建模', headlineMetric: 'accuracy', summaryMetrics: ['accuracy', 'valid'], showProductIndex: false },
}
