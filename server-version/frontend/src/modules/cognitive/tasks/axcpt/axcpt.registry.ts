import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./AxCptTask').then((m) => m.AxCptTask))
export const axcptEntry: CognitiveFrontendRegistryEntry = {
  testType: 'axcpt',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '情境线索持续操作 AX-CPT',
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
    { key: 'bxFalseAlarmRate', label: '非A后接X误选目标率', displayType: 'percentage' },
    { key: 'axHitRate', label: 'A后接X命中率', displayType: 'percentage' },
    { key: 'ayErrorRate', label: 'A后接非X误选目标率', displayType: 'percentage' },
    { key: 'byErrorRate', label: '非A后接非X误选目标率', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '情境线索持续操作 AX-CPT',
    headlineMetric: 'bxFalseAlarmRate',
    summaryMetrics: ['bxFalseAlarmRate', 'axHitRate', 'ayErrorRate', 'byErrorRate'],
    showProductIndex: false,
    disclaimer:
      '阅读字母的熟悉度、反应速度、练习和罕见条件样本影响比例。不能根据一次表现断定个人控制策略、诊断或人群排序。',
  },
}
