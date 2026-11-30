import { buildMemorySpeedRunnerEntry } from '../shared/cognitive-ability/memory-speed/registry-entry'

export const entry = {
  ...buildMemorySpeedRunnerEntry('符号意义联结', 'numerator'),
  testType: 'ecab_symbolmeaninglink', engineVersion: '1.0.0', scoringVersion: '1.0.0',
}
