import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const faceidentityEntry: CognitiveFrontendRegistryEntry = {
  testType: 'faceidentity',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '跨视角陌生面孔匹配',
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
    { key: 'sameHitRate', label: '同人命中率', displayType: 'percentage' },
    { key: 'falseMatchRate', label: '异人误认率', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '跨视角陌生面孔匹配',
    headlineMetric: 'sameHitRate',
    summaryMetrics: ['sameHitRate', 'falseMatchRate'],
    showProductIndex: false,
    disclaimer:
      '合成面孔采用相同的照明、表情、底色和造型条件；由几何参数确定同一性，真实人脸泛化及年龄适用性待检验。',
  },
}
