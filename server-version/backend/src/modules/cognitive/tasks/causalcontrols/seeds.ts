import type { CognitiveSeed } from '../../task-seed.types'
import { gradeBands, gradeConfig, type Band } from './protocol'
export const seeds: CognitiveSeed[] = (Object.keys(gradeBands) as Band[]).map((band) => ({
  testType: 'causalcontrols',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: gradeBands[band].version,
  name: '控制变量与因果证据判断 · ' + gradeBands[band].label,
  status: 'DRAFT',
  config: gradeConfig(band),
}))
