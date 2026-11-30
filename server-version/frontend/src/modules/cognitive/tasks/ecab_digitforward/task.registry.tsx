import { buildMemorySpeedRunnerEntry } from '../shared/cognitive-ability/memory-speed/registry-entry'

export const entry = {
  ...buildMemorySpeedRunnerEntry('数字顺背', 'numerator'),
  testType: 'ecab_digitforward', engineVersion: '1.0.0', scoringVersion: '1.0.0',
}
