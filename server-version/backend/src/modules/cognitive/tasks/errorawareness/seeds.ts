import type { CognitiveSeed } from '../../task-seed.types'
import { materialVersion } from '../../error-monitoring/protocol'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'errorawareness',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    name: '反馈前错误觉察',
    config: {
      totalTrials: 96,
      stimulusSetVersion: materialVersion('errorawareness'),
      report: { reportVersion: '3.0.0', referenceMode: 'none' },
    },
  },
]
