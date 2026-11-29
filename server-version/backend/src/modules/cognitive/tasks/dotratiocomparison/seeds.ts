import type { CognitiveSeed } from '../../task-seed.types'
import { dotConfig } from './protocol'
export const seeds: CognitiveSeed[] = [
  {
    testType: 'dotratiocomparison',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    name: '双点阵数量比辨别',
    status: 'DRAFT',
    config: dotConfig,
  },
]
