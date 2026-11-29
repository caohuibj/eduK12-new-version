import type { RegistryEntry, CognitiveProfile, MetricDefinition } from '../../cognitive.types'
import { metric } from '../../task-primitives'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { ENUMERATION_IDENTITY, enumerationConfig, type EnumerationConfig } from './protocol'
import { enumerationConfigSchema, enumerationTrialSchema, type FormalRecord } from './schema'
import { scoreEnumeration } from './scorer'

const profiles: CognitiveProfile[] = ['experience', 'research']
const numeric = (key: string, label: string, unit: MetricDefinition['unit'], direction: MetricDefinition['direction'], role: MetricDefinition['role'], type?: MetricDefinition['valueType']) =>
  metric(key, label, '非符号数量知觉', unit, direction, role, { availableProfiles: profiles, ...(type === 'number' && unit === 'count' ? { precision: 2 } : {}), ...(type ? { valueType: type } : {}) })
const metrics = [
  numeric('overallAccuracy', '点数相符比例', 'ratio', 'higher_is_better', 'primary'),
  numeric('meanAbsoluteError', '平均相差的点数', 'count', 'lower_is_better', 'primary', 'number'),
  numeric('signedMeanError', '平均点数偏差', 'count', 'signed', 'secondary', 'number'),
  numeric('includedTrialCount', '纳入计算次数', 'count', 'descriptive', 'secondary'),
  numeric('excludedTrialCount', '排除次数', 'count', 'descriptive', 'secondary'),
  numeric('expectedTrialCount', '计划正式次数', 'count', 'descriptive', 'secondary'),
  numeric('correctTrialCount', '判断正确次数', 'count', 'descriptive', 'secondary'),
  numeric('overReportedTrialCount', '点数偏多次数', 'count', 'descriptive', 'secondary'),
  numeric('underReportedTrialCount', '点数偏少次数', 'count', 'descriptive', 'secondary'),
  numeric('meanObservedExposureMs', '实际记录的平均曝光时间', 'ms', 'descriptive', 'secondary'),
  numeric('maxObservedExposureMs', '实际记录的最长曝光时间', 'ms', 'descriptive', 'secondary'),
  ...[5, 6, 7, 8, 9].flatMap(n => [
    numeric('correctAt' + n, n + '个点 · 判断正确次数', 'count', 'descriptive', 'secondary'),
    numeric('includedAt' + n, n + '个点 · 纳入计算次数', 'count', 'descriptive', 'secondary'),
  ]),
  numeric('byQuantity', '各点数的统计', 'map', 'descriptive', 'research_only', 'array'),
  numeric('excludedTrialReasons', '试次排除原因', 'map', 'descriptive', 'research_only'),
]
const entry: RegistryEntry<EnumerationConfig, FormalRecord> = {
  ...ENUMERATION_IDENTITY, name: '短时点数判断', category: 'numerical_cognition', recommendedForCreate: true,
  configSchema: enumerationConfigSchema, trialSchema: enumerationTrialSchema, score: scoreEnumeration,
  finalSubmission: fixedCountFinalSubmission('totalTrials'),
  profiles: {
    experience: { profile: 'experience', estimatedMinutes: [2, 5], configPatch: enumerationConfig('experience') as unknown as Record<string, unknown>, reportCaveats: ['体验版25轮，仅描述本次估计。'] },
    research: { profile: 'research', estimatedMinutes: [6, 12], configPatch: enumerationConfig('research') as unknown as Record<string, unknown>, reportCaveats: ['研究版100轮，屏幕实际时序和个体测量可靠性未经验证。'] },
  },
  profileDefinitionVersion: '1.0.0', metricDefinitionVersion: '1.0.0', qualityDefinitionVersion: '1.0.0', reportDefinitionVersion: '3.0.0',
  metricDefinitions: Object.fromEntries(metrics.map(m => [m.key, m])), referenceEligibleMetricKeys: [],
  qualityDefinitions: {
    noIncludedRecords: { key: 'noIncludedRecords', label: '没有有效作答', description: '没有可纳入计算的正式作答。' },
    technicalExclusions: { key: 'technicalExclusions', label: '部分作答已排除', description: '中断、提前输入或缺少呈现证据的记录不计入分母。' },
  },
  reportDefinition: { title: '短时点数判断', showProductIndex: false, headlineMetric: 'overallAccuracy',
    primaryMetrics: ['overallAccuracy', 'meanAbsoluteError', 'includedTrialCount'], secondaryMetrics: ['signedMeanError', 'correctTrialCount', 'overReportedTrialCount', 'underReportedTrialCount', 'excludedTrialCount', 'expectedTrialCount'],
    disclaimer: '本报告描述本次短时点数判断。设备刷新、观看距离、疲劳与操作方式均可影响结果，不能据此推算个人数量知觉阈值或同龄排名。' },
  executionSemantics: {
    protocol: { schemaVersion: 1, key: 'enumeration/1.0.0/1.0.0', version: '1.0.0', clock: 'performance', randomizationAlgorithmVersion: ENUMERATION_IDENTITY.randomizationAlgorithmVersion,
      trialEnvelopeVersion: 1, phases: [{key:'test', persists:true, required:true}], measurementCriticalConfigPaths: ['*'] },
    metricCategories: Object.fromEntries(metrics.map(m => [m.key, 'numerical_cognition'])),
    qualityEffects: { noIncludedRecords: 'invalid', technicalExclusions: 'limited' }, legacyStatus: 'DRAFT',
  },
}
export const executionEntries = [entry] as unknown as RegistryEntry<unknown, unknown>[]
