import { buildMemorySpeedRunnerEntry } from '../shared/cognitive-ability/memory-speed/registry-entry'

export const entry = {
  ...buildMemorySpeedRunnerEntry('视觉序列广度', 'numerator'),
  testType: 'ecab_visualsequence', engineVersion: '1.0.0', scoringVersion: '1.0.0',
}
