import { buildMemorySpeedRunnerEntry } from '../shared/cognitive-ability/memory-speed/registry-entry'

export const entry = {
  ...buildMemorySpeedRunnerEntry('字词快速命名', 'firstNamingRate'),
  testType: 'ecab_rapidnaming', engineVersion: '1.0.0', scoringVersion: '1.0.0',
}
