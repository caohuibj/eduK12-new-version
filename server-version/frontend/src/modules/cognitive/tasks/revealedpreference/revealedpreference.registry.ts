import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const revealedpreferenceEntry: CognitiveFrontendRegistryEntry = {
  testType: 'revealedpreference',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '奖励组合的显示偏好选择',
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
    { key: 'garpViolations', label: 'GARP违反有序对', displayType: 'number' },
    { key: 'repeatConsistency', label: '重复预算选择一致率', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '奖励组合的显示偏好选择',
    headlineMetric: 'garpViolations',
    summaryMetrics: ['garpViolations', 'repeatConsistency'],
    showProductIndex: false,
    disclaimer:
      '适用于理解整数价格和预算的学生。有限的虚拟商品、离散单位及偏好稳定假设影响解释；违反次数不能评定个人决策优劣。',
  },
}
