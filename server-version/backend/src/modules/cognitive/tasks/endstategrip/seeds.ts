import type { CognitiveSeed } from '../../task-seed.types'
const material = 'endstategrip-onsite-v1'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'endstategrip',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    name: '终态舒适性抓握规划',
    config: {
      totalTrials: 2,
      stimulusSetVersion: material,
      report: { reportVersion: '3.0.0', referenceMode: 'none' },
    },
  },
]
