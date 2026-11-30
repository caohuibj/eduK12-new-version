import { buildMemorySpeedRunnerEntry } from '../shared/cognitive-ability/memory-speed/registry-entry'

export const entry = {
  ...buildMemorySpeedRunnerEntry('多目标符号搜索', 'numerator'),
  testType: 'ecab_symbolsearch', engineVersion: '1.0.0', scoringVersion: '1.0.0',
}
