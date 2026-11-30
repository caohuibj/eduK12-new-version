import { buildMemorySpeedRunnerEntry } from '../shared/cognitive-ability/memory-speed/registry-entry'

export const entry = {
  ...buildMemorySpeedRunnerEntry('空间整合', 'numerator'),
  testType: 'ecab_spatialintegration', engineVersion: '1.0.0', scoringVersion: '1.0.0',
}
