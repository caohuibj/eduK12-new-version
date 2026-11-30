import { buildMemorySpeedRunnerEntry } from '../shared/cognitive-ability/memory-speed/registry-entry'

export const entry = {
  ...buildMemorySpeedRunnerEntry('视觉划消', 'regularHits'),
  testType: 'ecab_cancellation', engineVersion: '1.0.0', scoringVersion: '1.0.0',
}
