import { buildMemorySpeedRunnerEntry } from '../shared/cognitive-ability/memory-speed/registry-entry'

export const entry = {
  ...buildMemorySpeedRunnerEntry('数字升序广度', 'numerator'),
  testType: 'ecab_digitsequence', engineVersion: '1.0.0', scoringVersion: '1.0.0',
}
