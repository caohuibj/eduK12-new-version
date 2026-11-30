import type { CognitiveFrontendRegistryEntry } from '../../registry'

export function buildSpecialtyRunnerEntry(name: string, headlineMetric: string):
  Omit<CognitiveFrontendRegistryEntry, 'testType' | 'engineVersion' | 'scoringVersion'> {
  return {
    name, completionMode: 'task',
    RunnerComponent: () => <p role="alert">此试测须从本人获分配的学校测评进入。</p>,
    readiness: {
      category: 'staged', inputs: ['keyboard', 'pointer'], orientation: 'any', globalKeyboardCapture: false,
      resumeDisposition: 'restart-required', resumeReason: '保留已经锁定的正式记录。', frozenMediaSlots: ['instruction', 'example', 'stimulus'],
    },
    metricDefinitions: [],
    reportDefinition: { title: name, headlineMetric, summaryMetrics: [headlineMetric], showProductIndex: false },
  }
}
