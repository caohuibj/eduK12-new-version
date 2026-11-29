import type { CognitiveProfile, CognitiveProfileDefinition, RegistryEntry } from '../../cognitive.types'
import { metric } from '../../task-primitives'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { scheduleVersion } from './protocol'
import { configSchema, trialSchema, type Config, type Trial } from './schema'
import { score } from './scorer'
import { binKeys, metricInfo } from './metric-info'
import { executionSemantics } from './semantics'

const profile = (profile: CognitiveProfile, totalTrials: number, estimatedMinutes: [number, number]): CognitiveProfileDefinition => ({
  profile, estimatedMinutes, configPatch: { totalTrials },
  reportCaveats: [totalTrials + '道正式题。各档配对数量取决于本次实际选择，个别题即可改变小样本档的正确率。'],
})
export const executionEntries: RegistryEntry<Config, Trial>[] = [{
  testType: 'perceptual-confidence', name: '知觉判断与信心', category: 'metacognition',
  engineVersion: '1.0.0', scoringVersion: '1.0.0', randomizationAlgorithmVersion: scheduleVersion,
  configSchema, trialSchema, score, finalSubmission: fixedCountFinalSubmission('totalTrials'), executionSemantics,
  profileDefinitionVersion: '1.0.0',
  profiles: { experience: profile('experience', 12, [3, 5]), standard: profile('standard', 60, [7, 11]), research: profile('research', 300, [24, 35]) },
  metricDefinitionVersion: '1.0.0',
  metricDefinitions: Object.fromEntries(Object.entries(metricInfo).map(([key, info]) => [key,
    metric(key, info.label, 'confidence_monitoring', info.valueUnit, 'descriptive',
      key === 'judgmentAccuracy' || key === 'judgedCount' ? 'secondary' : 'primary', { description: info.explanation })])),
  referenceEligibleMetricKeys: [],
  qualityDefinitionVersion: '1.0.0',
  qualityDefinitions: {
    noJudgments: { key: 'noJudgments', label: '没有可用位置判断', description: '没有已判断且曝光时间合规的题目。' },
    timingDeviation: { key: 'timingDeviation', label: '图案曝光时间异常', description: '正式图案预定呈现200毫秒。浏览器帧间隔测得的曝光偏离目标超过50毫秒时，该题排除。' },
    noPairs: { key: 'noPairs', label: '没有完整配对', description: '没有可对照的信心与判断记录。' },
    incompletePairs: { key: 'incompletePairs', label: '部分题目缺少配对', description: '跳过或中断的题目未计入分档。' },
    interrupted: { key: 'interrupted', label: '图案显示或作答中断', description: '图案已呈现时显示区域不足、切换窗口或页面不可见，均记为中断；已完成的位置判断保留。' },
  },
  reportDefinitionVersion: '3.0.0',
  reportDefinition: { title: '知觉判断与信心', headlineMetric: 'pairedCount', primaryMetrics: ['pairedCount', ...binKeys],
    secondaryMetrics: ['judgedCount', 'judgmentAccuracy'], disclaimer: '信心档次只表示把握的顺序。结果描述本次作答。', showProductIndex: false },
  recommendedForCreate: true,
}]
