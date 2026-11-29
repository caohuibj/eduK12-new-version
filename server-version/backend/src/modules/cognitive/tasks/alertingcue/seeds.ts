import type { CognitiveSeed } from '../../task-seed.types'
import { stimulusVersion } from './protocol'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'alertingcue',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    name: '非空间预警提示反应',
    config: {
      totalTrials: 48,
      stimulusSetVersion: stimulusVersion,
      report: { reportVersion: '3.0.0', referenceMode: 'none' },
    },
  },
]
