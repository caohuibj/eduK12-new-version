import type { CognitiveSeed } from '../../task-seed.types'
const material = 'personorientation-onsite-v1'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'personorientation',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    name: '人物与自我定向分测验',
    config: {
      totalTrials: 1,
      stimulusSetVersion: material,
      report: { reportVersion: '3.0.0', referenceMode: 'none' },
    },
  },
]
