import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const effortdiscountEntry: CognitiveFrontendRegistryEntry = {
  testType: 'effortdiscount',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '努力折扣选择',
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
    { key: 'choiceRate2', label: '同为2分时选交替规则的比例', displayType: 'percentage' },
    { key: 'choiceRate4', label: '4分时选交替规则的比例', displayType: 'percentage' },
    { key: 'choiceRate6', label: '6分时选交替规则的比例', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '努力折扣选择',
    headlineMetric: 'choiceRate2',
    summaryMetrics: ['choiceRate2', 'choiceRate4', 'choiceRate6'],
    showProductIndex: false,
    disclaimer: '任务积分是虚拟奖励。规则切换能力、疲劳、算术熟悉度和成功预期影响选择；本版描述分奖励选择率。',
  },
}
