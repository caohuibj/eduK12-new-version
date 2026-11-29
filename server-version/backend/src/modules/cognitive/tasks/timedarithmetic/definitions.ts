import type { MetricDefinition } from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const metricInfo:Record<string,{label:string;explanation:string;unit:'count'|'ratio'|'ms';displayUnit?:string}> = {
  correctCount:{label:'答对题数',explanation:'提交并经服务器核对为正确整数的题数。',unit:'count'},
  correctPerMinute:{label:'每分钟答对题数',explanation:'正确题数除以完整计时段的分钟数；提前做完全部材料时用实际用时。',unit:'count',displayUnit:'题/分钟'},
  accuracy:{label:'已答题正确率',explanation:'答对题数除以实际提交了有效整数的题数，含正确和错误。',unit:'ratio'},
  answeredCount:{label:'有效作答题数',explanation:'确认了一至三位非负整数的题数。',unit:'count'},
  errorCount:{label:'算错题数',explanation:'已确认整数与该题正确结果不同的题数。',unit:'count'},
  invalidInputCount:{label:'输入格式提示次数',explanation:'空白、超过三位或非整数字符触发提交提示的次数。同题可多次修正。',unit:'count'},
  skippedCount:{label:'主动跳过题数',explanation:'选择跳过并继续下一题的次数。',unit:'count'},
  unfinishedCount:{label:'已显示未答题数',explanation:'结束时仍显示在屏幕上且尚未确认或跳过的题数。',unit:'count'},
  unreachedCount:{label:'尚未呈现题数',explanation:'冻结序列中本次尚未呈现的算式个数。',unit:'count'},
  effectiveSeconds:{label:'实际计时时长',explanation:'从首题呈现至规定时限、做完材料或中断的时间。',unit:'count',displayUnit:'秒'},
  medianCorrectMs:{label:'正确题用时中位数',explanation:'从该题呈现到正确答案确认的用时中位数，含阅读、计算、修正和输入。',unit:'ms'},
}
export const timingGates=['interrupted','noAnswers']
export const metricDefinitions:Record<string,MetricDefinition>=Object.fromEntries(Object.entries(metricInfo).map(([key,d])=>[
  key,metric(key,d.label,'arithmetic_fluency',d.unit,'descriptive',['correctCount','correctPerMinute','accuracy'].includes(key)?'primary':'secondary',
    {description:d.explanation,...(['correctPerMinute','effectiveSeconds'].includes(key)?{valueType:'number' as const,precision:2}:{}),
      ...(['correctPerMinute','accuracy','medianCorrectMs'].includes(key)?{requiresQualityFlags:timingGates}:{})}),
]))
export const primary=['correctCount','correctPerMinute','accuracy']
export const processKeys=Object.keys(metricInfo).filter(key=>!['correctPerMinute','accuracy','medianCorrectMs'].includes(key))
export const disclaimer='结果描述当前年级材料、输入方式和时限下的本次作答。课程暴露、录入速度和疲劳均会影响记录。'
