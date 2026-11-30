import type { CognitiveSeed } from '../../task-seed.types'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'tonedelaymatch',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    name: '非言语声音延迟匹配',
    status: 'DRAFT',
    config: {
      totalTrials: 48,
      stimulusSetVersion: 'sine-pair-v1',
      report: {
        reportVersion: '3.0.0',
        referenceMode: 'none',
      },
    },
  },
]
