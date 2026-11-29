import type { CognitiveSeed } from '../../task-seed.types'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'pitchdiscrimination',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    name: '纯音频率辨别',
    status: 'DRAFT',
    config: {
      totalTrials: 24,
      stimulusSetVersion: 'sine-pair-v1',
      report: {
        reportVersion: '3.0.0',
        referenceMode: 'none',
      },
    },
  },
]
