import type { CognitiveFrontendRegistryEntry } from '../../registry'

export function buildReasoningRunnerEntry(name: string):
  Omit<CognitiveFrontendRegistryEntry, 'testType' | 'engineVersion' | 'scoringVersion'> {
  return {
    name,
    completionMode: 'task',
    RunnerComponent: () => <p role="alert">此试测须从学校分配的测评中进入。</p>,
    readiness: {
      category: 'staged', inputs: ['keyboard', 'pointer'], orientation: 'any', globalKeyboardCapture: false,
      resumeDisposition: 'restart-required', resumeReason: '刷新后锁定已完成的记录并结束当前作答。',
      frozenMediaSlots: ['instruction', 'example', 'stimulus'],
    },
    metricDefinitions: [],
    reportDefinition: { title: name, headlineMetric: 'totalAccuracy', summaryMetrics: ['totalAccuracy', 'totalValid'], showProductIndex: false },
  }
}
