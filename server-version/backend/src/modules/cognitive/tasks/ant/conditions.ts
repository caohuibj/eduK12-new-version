import { cueTypes, flankerTypes } from './protocol'
import type { Cue, Flanker } from './protocol'

export const conditionNames: Record<Cue | Flanker, string> = {
  none: '无提示', central: '中央提示', double: '上下双提示', spatial_valid: '有效位置提示',
  congruent: '两侧同向', incongruent: '两侧反向', neutral: '单个箭头',
}
export const conditions = [...cueTypes, ...flankerTypes]
export const comparisons = [
  { key: 'orienting', label: '空间定向收益', first: 'central', second: 'spatial_valid' },
  { key: 'alerting', label: '预警收益', first: 'none', second: 'double' },
  { key: 'conflict', label: '侧翼干扰时间差', first: 'incongruent', second: 'congruent' },
] as const
