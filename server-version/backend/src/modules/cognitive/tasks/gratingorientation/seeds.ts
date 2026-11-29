import type { CognitiveSeed } from '../../task-seed.types'
const material = 'gratingorientation-onsite-v1'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'gratingorientation',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    name: '指腹光栅方向辨别',
    config: {
      totalTrials: 2,
      stimulusSetVersion: material,
      report: { reportVersion: '3.0.0', referenceMode: 'none' },
    },
  },
]
