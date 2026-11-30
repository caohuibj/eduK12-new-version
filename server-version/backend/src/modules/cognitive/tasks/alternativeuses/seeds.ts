import type { CognitiveSeed } from '../../task-seed.types'
import { material } from './protocol'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'alternativeuses',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    name: '多种用途与方案生成',
    config: {
      totalTrials: 2,
      stimulusSetVersion: material,
      report: { reportVersion: '3.0.0', referenceMode: 'none' },
    },
  },
]
