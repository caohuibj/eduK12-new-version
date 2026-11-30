import type { CognitiveSeed } from '../../task-seed.types'
import { stimulusVersion } from './protocol'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'axcpt',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    name: '情境线索持续操作 AX-CPT',
    config: {
      totalTrials: 80,
      stimulusSetVersion: stimulusVersion,
      report: { reportVersion: '3.0.0', referenceMode: 'none' },
    },
  },
]
