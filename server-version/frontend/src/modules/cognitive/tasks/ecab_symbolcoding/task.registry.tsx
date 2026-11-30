import { buildMemorySpeedRunnerEntry } from '../shared/cognitive-ability/memory-speed/registry-entry'

export const entry = {
  ...buildMemorySpeedRunnerEntry('连续符号编码', 'numerator'),
  testType: 'ecab_symbolcoding', engineVersion: '1.0.0', scoringVersion: '1.0.0',
}
