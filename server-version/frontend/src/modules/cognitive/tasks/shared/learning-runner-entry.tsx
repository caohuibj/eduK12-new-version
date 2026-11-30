import type { CognitiveFrontendRegistryEntry } from '../../registry'
import { LearningExperimentTask } from './LearningExperimentTask'
import type { LearningTask } from './learning-slot'

export function buildLearningRunnerEntry(task: LearningTask, name: string, metrics: string[]):
  Omit<CognitiveFrontendRegistryEntry, 'testType' | 'engineVersion' | 'scoringVersion'> {
  return {
    name,
    completionMode: 'task',
    RunnerComponent: ({ learningExperiment }) => learningExperiment
      ? <LearningExperimentTask task={task} {...learningExperiment} />
      : <p role="alert">此试测须从学校分配的测评中进入。</p>,
    readiness: {
      category: 'staged', inputs: ['keyboard', 'pointer', 'touch'], orientation: 'any', globalKeyboardCapture: false,
      resumeDisposition: 'restart-required', resumeReason: '刷新后锁定已完成的记录并结束当前作答。', frozenMediaSlots: ['instruction', 'example', 'stimulus'],
    },
    metricDefinitions: [],
    reportDefinition: { title: name, headlineMetric: metrics[0], summaryMetrics: metrics, showProductIndex: false },
  }
}
