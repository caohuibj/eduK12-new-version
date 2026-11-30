import { buildMemorySpeedRunnerEntry } from '../shared/cognitive-ability/memory-speed/registry-entry'

export const entry = {
  ...buildMemorySpeedRunnerEntry('动态数字广度', 'numerator'),
  testType: 'ecab_runningdigits', engineVersion: '1.0.0', scoringVersion: '1.0.0',
}
