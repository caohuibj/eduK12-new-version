import { buildMemorySpeedRunnerEntry } from '../shared/cognitive-ability/memory-speed/registry-entry'

export const entry = {
  ...buildMemorySpeedRunnerEntry('字母数字重排', 'numerator'),
  testType: 'ecab_letternumberreorder', engineVersion: '1.0.0', scoringVersion: '1.0.0',
}
