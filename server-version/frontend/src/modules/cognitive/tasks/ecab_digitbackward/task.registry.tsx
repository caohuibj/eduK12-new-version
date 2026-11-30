import { buildMemorySpeedRunnerEntry } from '../shared/cognitive-ability/memory-speed/registry-entry'

export const entry = {
  ...buildMemorySpeedRunnerEntry('数字倒背', 'numerator'),
  testType: 'ecab_digitbackward', engineVersion: '1.0.0', scoringVersion: '1.0.0',
}
