import type { CognitiveSeed } from '../../task-seed.types'
const material = 'nineholepeg-onsite-v1'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'nineholepeg',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    name: '九孔插板手部灵巧测验',
    config: {
      totalTrials: 1,
      stimulusSetVersion: material,
      report: { reportVersion: '3.0.0', referenceMode: 'none' },
    },
  },
]
