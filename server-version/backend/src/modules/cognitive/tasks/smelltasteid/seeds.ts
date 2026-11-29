import type { CognitiveSeed } from '../../task-seed.types'
const material = 'smelltasteid-onsite-v1'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'smelltasteid',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    name: '实体气味与味质辨识',
    config: {
      totalTrials: 2,
      stimulusSetVersion: material,
      report: { reportVersion: '3.0.0', referenceMode: 'none' },
    },
  },
]
