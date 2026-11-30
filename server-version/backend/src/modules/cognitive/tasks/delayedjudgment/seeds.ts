import type { CognitiveSeed } from '../../task-seed.types'
import { material } from './protocol'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'delayedjudgment',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    name: '延迟学习判断',
    config: {
      totalTrials: 2,
      stimulusSetVersion: material,
      report: { reportVersion: '3.0.0', referenceMode: 'none' },
    },
  },
]
