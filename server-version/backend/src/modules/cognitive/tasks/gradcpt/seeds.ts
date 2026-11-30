import type { CognitiveSeed } from '../../task-seed.types'
import { configFor } from './protocol'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'gradcpt',
    name: '渐变持续操作',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    status: 'DRAFT',
    config: configFor('experience'),
  },
]
