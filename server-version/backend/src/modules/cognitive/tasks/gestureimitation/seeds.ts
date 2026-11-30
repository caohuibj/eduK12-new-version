import type { CognitiveSeed } from '../../task-seed.types'
const material = 'gestureimitation-onsite-v1'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'gestureimitation',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    name: '有意义与无意义手势模仿',
    config: {
      totalTrials: 2,
      stimulusSetVersion: material,
      report: { reportVersion: '3.0.0', referenceMode: 'none' },
    },
  },
]
