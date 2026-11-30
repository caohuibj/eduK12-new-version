import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const Runner = deferredCognitiveRunner(() => import('./BeliefAccessTask').then((m) => m.BeliefAccessTask))
export const runner: CognitiveFrontendRegistryEntry = {
  testType: 'beliefaccess',
  name: '错误信念与知识可及性',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  readiness: {
    category: 'fixed-trial',
    inputs: ['keyboard', 'touch', 'pointer'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'restart-required',
    resumeReason: '读过的故事和已作答的各阶段不能在新页面重复呈现。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  completionMode: 'task',
  RunnerComponent: Runner,
  prepareRunner: Runner.prepare,
  metricDefinitions: [
    {
      key: 'scheduledCount',
      label: '安排情境数',
      displayType: 'number',
    },
    {
      key: 'interruptedCount',
      label: '中断情境数',
      displayType: 'number',
    },
    {
      key: 'skippedCount',
      label: '跳过问题数',
      displayType: 'number',
    },
    {
      key: 'beliefAnswered',
      label: '观点问已答数',
      displayType: 'number',
    },
    {
      key: 'factCorrect',
      label: '事实控制选对数',
      displayType: 'number',
    },
    {
      key: 'factCount',
      label: '事实控制有效数',
      displayType: 'number',
    },
    {
      key: 'memoryCorrect',
      label: '记忆控制选对数',
      displayType: 'number',
    },
    {
      key: 'memoryCount',
      label: '记忆控制有效数',
      displayType: 'number',
    },
    {
      key: 'controlFailedCount',
      label: '控制未通过情境数',
      displayType: 'number',
    },
    {
      key: 'controlledCount',
      label: '可解释观点题数',
      displayType: 'number',
    },
    {
      key: 'controlledCorrect',
      label: '可解释观点选对数',
      displayType: 'number',
    },
    {
      key: 'controlledAccuracy',
      label: '通过控制后的观点正确率',
      displayType: 'percentage',
    },
    {
      key: 'falseBeliefCount',
      label: '错误信念有效数',
      displayType: 'number',
    },
    {
      key: 'falseBeliefCorrect',
      label: '错误信念选对数',
      displayType: 'number',
    },
    {
      key: 'falseBeliefAccuracy',
      label: '错误信念推断正确率',
      displayType: 'percentage',
    },
    {
      key: 'accessCount',
      label: '知识可及性有效数',
      displayType: 'number',
    },
    {
      key: 'accessCorrect',
      label: '知识可及性选对数',
      displayType: 'number',
    },
    {
      key: 'accessAccuracy',
      label: '知识可及性推断正确率',
      displayType: 'percentage',
    },
  ],
  reportDefinition: {
    title: '错误信念与知识可及性',
    headlineMetric: 'controlledCount',
    summaryMetrics: ['controlledAccuracy', 'falseBeliefAccuracy', 'accessAccuracy'],
    showProductIndex: false,
    disclaimer: '按分龄材料解释本次人物观点推断。故事理解、工作记忆及语言经验影响作答，尚无本地年龄常模。',
  },
}
