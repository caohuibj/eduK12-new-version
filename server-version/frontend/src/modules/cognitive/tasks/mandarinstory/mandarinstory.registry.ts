import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const mandarinstoryEntry: CognitiveFrontendRegistryEntry = {
  testType: 'mandarinstory',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '普通话口头故事理解',
  RunnerComponent: runner,
  prepareRunner: runner.prepare,
  completionMode: 'task',
  readiness: {
    category: 'staged',
    inputs: ['keyboard', 'touch', 'pointer'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'restart-required',
    resumeReason: '刷新会中断本区组的材料和作答顺序。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    { key: 'factCorrect', label: '明示信息答对数', displayType: 'number' },
    { key: 'goalCorrect', label: '角色目标答对数', displayType: 'number' },
    { key: 'causeCorrect', label: '因果推断答对数', displayType: 'number' },
  ],
  reportDefinition: {
    title: '普通话口头故事理解',
    headlineMetric: 'factCorrect',
    summaryMetrics: ['factCorrect', 'goalCorrect', 'causeCorrect'],
    showProductIndex: false,
    disclaimer:
      '合成普通话、家庭语言、听力、短时记忆及设备影响表现。每类仅两题，候选版本的分龄可懂度、难度等值和重测尚待核实。',
  },
}
