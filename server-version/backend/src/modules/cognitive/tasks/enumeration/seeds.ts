import type { CognitiveSeed } from '../../task-seed.types'
import { enumerationConfig } from './protocol'

export const seeds: CognitiveSeed[] = [{
  testType: 'enumeration', engineVersion: '1.0.0', scoringVersion: '1.0.0', configVersion: '1.0.0',
  name: '短时点数判断', status: 'DRAFT', config: { ...enumerationConfig('experience') },
}]
