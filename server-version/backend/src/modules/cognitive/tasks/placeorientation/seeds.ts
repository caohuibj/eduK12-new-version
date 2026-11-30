import type { CognitiveSeed } from '../../task-seed.types'
const material = 'placeorientation-onsite-v1'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'placeorientation',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    name: '现实场所定向分测验',
    config: {
      totalTrials: 1,
      stimulusSetVersion: material,
      report: { reportVersion: '3.0.0', referenceMode: 'none' },
    },
  },
]
