import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const referentialcommunicationEntry: CognitiveFrontendRegistryEntry = {
  testType: 'referentialcommunication',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '共同知识下的指称沟通',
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
    { key: 'speakerIntrusionRate', label: '同伴指令诱项误选率', displayType: 'percentage' },
    { key: 'ruleIntrusionRate', label: '非社会规则诱项误选率', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '共同知识下的指称沟通',
    headlineMetric: 'speakerIntrusionRate',
    summaryMetrics: ['speakerIntrusionRate', 'ruleIntrusionRate'],
    showProductIndex: false,
    disclaimer:
      '规则保持、视觉搜索和物品大小辨别会影响作答。区组内机会有限，分母随材料中断变化；两种条件的差异不宜单独解释为社会能力。',
  },
}
