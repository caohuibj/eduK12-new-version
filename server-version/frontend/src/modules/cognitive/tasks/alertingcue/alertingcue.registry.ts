import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./AlertingCueTask').then((m) => m.AlertingCueTask))
export const alertingcueEntry: CognitiveFrontendRegistryEntry = {
  testType: 'alertingcue',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '非空间预警提示反应',
  RunnerComponent: runner,
  prepareRunner: runner.prepare,
  completionMode: 'task',
  readiness: {
    category: 'staged',
    inputs: ['keyboard', 'touch', 'pointer'],
    orientation: 'any',
    globalKeyboardCapture: true,
    resumeDisposition: 'restart-required',
    resumeReason: '刷新后无法确定已显示的线索和正在计时的目标。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    { key: 'alertingBenefitMs', label: '匹配条件预警时间差', displayType: 'ms' },
    { key: 'warnedOmissions', label: '有预警漏答数', displayType: 'number' },
    { key: 'unwarnedOmissions', label: '无预警漏答数', displayType: 'number' },
  ],
  reportDefinition: {
    title: '非空间预警提示反应',
    headlineMetric: 'alertingBenefitMs',
    summaryMetrics: ['alertingBenefitMs', 'warnedOmissions', 'unwarnedOmissions'],
    showProductIndex: false,
    disclaimer:
      '本地浏览器的显示刷新、反应设备、疲劳与速度准确权衡影响结果。预警差值不是个人恒定警觉水平，尚无本地年龄常模。',
  },
}
