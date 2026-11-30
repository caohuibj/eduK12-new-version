import type { CognitiveSeed } from '../../task-seed.types'
import { material } from './protocol'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'creativerevision',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    name: '创意评鉴与方案修订',
    config: {
      totalTrials: 2,
      stimulusSetVersion: material,
      report: { reportVersion: '3.0.0', referenceMode: 'none' },
    },
  },
]
