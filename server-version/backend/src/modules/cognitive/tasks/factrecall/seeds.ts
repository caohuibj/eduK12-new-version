import type { CognitiveSeed } from '../../task-seed.types'
import { bands, gradeConfig, type Band } from './protocol'
export const seeds: CognitiveSeed[] = (Object.keys(bands) as Band[]).map((b) => ({
  testType: 'factrecall',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: bands[b].version,
  name: '一般事实线索回忆 · ' + bands[b].label,
  status: 'DRAFT',
  config: gradeConfig(b),
}))
