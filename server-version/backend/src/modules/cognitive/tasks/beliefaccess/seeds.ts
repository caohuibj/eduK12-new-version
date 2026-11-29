import type { CognitiveSeed } from '../../task-seed.types'
import { gradeBands, gradeConfig, type Band } from './protocol'
export const seeds: CognitiveSeed[] = (Object.keys(gradeBands) as Band[]).map((band) => ({
  testType: 'beliefaccess',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: gradeBands[band].version,
  name: '错误信念与知识可及性 · ' + gradeBands[band].label,
  status: 'DRAFT',
  config: gradeConfig(band),
}))
