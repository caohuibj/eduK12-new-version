import type { MetricDefinition } from '../../cognitive.types'
import { metric } from '../../task-primitives'

export const metricDefinitions: Record<string, MetricDefinition> = {}
export const medianKeys = ['twoMedianRtMs', 'fourMedianRtMs']
for (const [prefix, name] of [['two', '二选'], ['four', '四选']]) {
  for (const [suffix, label, description, unit] of [
    ['MedianRtMs','正确反应时中位数','从图形出现至有效、正确的第一次按键或触按的中位用时。','ms'],
    ['Scheduled','计划次数','该条件计划的正式试次数。','count'],
    ['Valid','有效次数','排除抢答、时序异常与中断后，该条件用于计算正确率的次数。','count'],
    ['Correct','答对次数','有效试次中按对键或按钮的次数，也是本条件反应时的样本量。','count'],
    ['Wrong','错答次数','有效试次中选择了另一有效选项的次数。','count'],
    ['Omissions','漏答次数','在显示正常且没有提前反应的试次中，两秒内没有选中有效选项的次数。','count'],
    ['Accuracy','正确率','正确次数除以有效次数。分母包含错误和漏答。','ratio'],
  ] as const) {
    const key = prefix + suffix
    metricDefinitions[key] = metric(key, name + label, 'choice_reaction_speed', unit, 'descriptive', suffix === 'MedianRtMs' ? 'primary' : 'secondary',
      { description, ...(suffix === 'MedianRtMs' ? { requiresQualityFlags: [prefix + 'RtUnavailable'] } : {}) })
  }
}
metricDefinitions.fourMinusTwoMs = metric('fourMinusTwoMs', '四选减二选的用时差', 'choice_reaction_speed', 'ms', 'signed', 'secondary', {
  description: '四选正确反应时中位数减去二选中位数。正值表示这次四选较慢，负值表示这次四选较快。',
  requiresQualityFlags: ['twoRtUnavailable','fourRtUnavailable','mixedInput'],
})
for (const [key, label, description] of [
  ['prematureCount','提前反应次数','图形出现前抢按，或图形出现后不足150毫秒即反应的试次数。'],
  ['interruptedCount','中断次数','切换窗口、窗口大小改变或事件时钟异常的试次数。'],
  ['timingDeviationCount','等待时序异常次数','实际等待与冻结计划相差超过80毫秒的试次数。'],
]) metricDefinitions[key] = metric(key, label, 'choice_reaction_speed', 'count', 'descriptive', 'secondary', { description })

const gate = '本条件至少须有75%计划试次有效、8次有效正确反应、正确率高于随机选择水平，且仅使用一种输入方式。此门槛用于本协议的描述性报告。'
export const qualityDefinitions = Object.fromEntries([
  ['noUsableTrials','本次没有有效试次','所有正式题均出现抢答、中断或呈现异常。'],
  ['twoRtUnavailable','二选用时证据不足',gate], ['fourRtUnavailable','四选用时证据不足',gate],
  ['mixedInput','输入设备有变化','同一条件内混用输入方式将撤下本条件用时。两条件使用不同输入方式时撤下用时差。'],
  ['excludedTrials','部分试次未纳入','报告分别列出提前反应、中断和时序异常次数。同一试次可出现多个原因。'],
].map(([key,label,description]) => [key, { key, label, description }]))
