import type { CognitiveFrontendRegistryEntry } from '../../../../registry'

export function buildMemorySpeedRunnerEntry(name: string, headline: string):
  Omit<CognitiveFrontendRegistryEntry, 'testType' | 'engineVersion' | 'scoringVersion'> {
  return {
    name,
    completionMode: 'task',
    RunnerComponent: () => <p role="alert">请从已分配的受控测评中进入本任务。</p>,
    readiness: {
      category: 'staged', inputs: ['keyboard', 'pointer'], orientation: 'any', globalKeyboardCapture: false,
      resumeDisposition: 'restart-required', resumeReason: '正在播放或呈现的刺激无法重播。',
      frozenMediaSlots: ['instruction', 'example', 'stimulus'],
    },
    metricDefinitions: [],
    reportDefinition: { title: name, headlineMetric: headline, summaryMetrics: [headline, 'validItems'], showProductIndex: false },
  }
}
