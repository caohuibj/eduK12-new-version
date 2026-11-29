import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['bxFalseAlarmRate', 'axHitRate', 'ayErrorRate', 'byErrorRate']
export const rows: [string, string, 'count' | 'ms' | 'ratio', string][] = [
  ['answeredCount', '合格作答数', 'count', '按时实际作答并通过呈现与抢答检查的题数。'],
  ['errorCount', '选择错误次数', 'count', '合格作答中选择了错误按键的次数。'],
  ['omissionCount', '漏答次数', 'count', '在正常呈现且未抢答的试次中，目标消失仍未选择。'],
  ['prematureCount', '提前作答题数', 'count', '目标出现前有按键，或反应时间短于150毫秒，整题排除。'],
  ['interruptedCount', '中断题数', 'count', '切换窗口、屏幕变化或事件时钟无效时排除当前题。'],
  ['timingExcluded', '呈现时间异常题数', 'count', '实际阶段时间超出协议容差的题数。'],
  ['axAnswered', 'A后接X合格作答数', 'count', '该组合按时实际选择的有效题数，是对应比例的分母。'],
  ['axOmissions', 'A后接X漏答数', 'count', '该组合中完整呈现、没有提前按键而未作答的次数。'],
  ['axHits', 'A后接X目标命中数', 'count', '该组合有效作答时按下「目标组合」的次数。'],
  ['axHitRate', 'A后接X命中率', 'ratio', '该组合选目标数 / 该组合合格实际作答数，至少三次实际作答才估计。'],
  ['bxAnswered', '非A后接X合格作答数', 'count', '该组合按时实际选择的有效题数，是对应比例的分母。'],
  ['bxOmissions', '非A后接X漏答数', 'count', '该组合中完整呈现、没有提前按键而未作答的次数。'],
  ['bxFalseAlarms', '非A后接X误选目标数', 'count', '该组合有效作答时按下「目标组合」的次数。'],
  [
    'bxFalseAlarmRate',
    '非A后接X误选目标率',
    'ratio',
    '该组合选目标数 / 该组合合格实际作答数，至少三次实际作答才估计。',
  ],
  ['ayAnswered', 'A后接非X合格作答数', 'count', '该组合按时实际选择的有效题数，是对应比例的分母。'],
  ['ayOmissions', 'A后接非X漏答数', 'count', '该组合中完整呈现、没有提前按键而未作答的次数。'],
  ['ayFalseAlarms', 'A后接非X误选目标数', 'count', '该组合有效作答时按下「目标组合」的次数。'],
  ['ayErrorRate', 'A后接非X误选目标率', 'ratio', '该组合选目标数 / 该组合合格实际作答数，至少三次实际作答才估计。'],
  ['byAnswered', '非A后接非X合格作答数', 'count', '该组合按时实际选择的有效题数，是对应比例的分母。'],
  ['byOmissions', '非A后接非X漏答数', 'count', '该组合中完整呈现、没有提前按键而未作答的次数。'],
  ['byFalseAlarms', '非A后接非X误选目标数', 'count', '该组合有效作答时按下「目标组合」的次数。'],
  ['byErrorRate', '非A后接非X误选目标率', 'ratio', '该组合选目标数 / 该组合合格实际作答数，至少三次实际作答才估计。'],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(key, label, 'context_maintenance', unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary', {
      description,
    }),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['noUsableResponses', '没有合格作答', '缺少可作行为解释的实际选择。'],
    ['hasOmissions', '有漏答', '请与各条件的漏答数一起阅读。'],
    ['hasExclusions', '有排除的试次', '提前反应、中断和异常呈现分别计数。'],
    ['sparseConditions', '有条件作答不足', '该条件少于三次合格实际作答，暂不估计对应比例。'],
  ].map(([key, label, description]) => [key, { key, label, description }]),
)
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: {
    profile: 'experience',
    estimatedMinutes: [4, 7],
    configPatch: { totalTrials: 40 },
    reportCaveats: ['本档共40题，每种少见组合计划4次，降级时不估计对应比例。'],
  },
  standard: {
    profile: 'standard',
    estimatedMinutes: [7, 11],
    configPatch: { totalTrials: 80 },
    reportCaveats: ['本档共80题，每种少见组合计划8次，降级时不估计对应比例。'],
  },
  research: {
    profile: 'research',
    estimatedMinutes: [11, 16],
    configPatch: { totalTrials: 120 },
    reportCaveats: ['本档共120题，每种少见组合计划12次，降级时不估计对应比例。'],
  },
}
