import type { CognitiveSeed } from '../../task-seed.types'
import { material } from './protocol'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'motorretention',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    name: '动作序列技能学习与延迟保持',
    config: {
      totalTrials: 2,
      boutsPerVisit: 6,
      stimulusSetVersion: material,
      report: { reportVersion: '3.0.0', referenceMode: 'none' },
    },
  },
]
