import type { CognitiveSeed } from '../../task-seed.types'
import { configFor } from './protocol'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'mot',
    name: '多目标追踪',
    engineVersion: '2.0.0',
    scoringVersion: '2.0.0',
    configVersion: '2.0.0',
    status: 'DRAFT',
    config: configFor('standard'),
  },
]
