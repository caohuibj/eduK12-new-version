import type { CognitiveSeed } from '../../task-seed.types'
import { materialVersion } from '../../error-monitoring/protocol'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'posterroradjustment',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    name: '错误后的行为调整',
    config: {
      totalTrials: 96,
      stimulusSetVersion: materialVersion('posterroradjustment'),
      report: { reportVersion: '3.0.0', referenceMode: 'none' },
    },
  },
]
