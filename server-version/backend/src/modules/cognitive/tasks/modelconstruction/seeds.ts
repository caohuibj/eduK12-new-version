import type { CognitiveSeed } from '../../task-seed.types'
const material = 'modelconstruction-onsite-v1'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'modelconstruction',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    name: '按模型进行空间构造',
    config: {
      totalTrials: 2,
      stimulusSetVersion: material,
      report: { reportVersion: '3.0.0', referenceMode: 'none' },
    },
  },
]
