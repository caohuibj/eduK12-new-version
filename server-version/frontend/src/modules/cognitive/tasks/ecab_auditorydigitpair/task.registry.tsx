import { buildMemorySpeedRunnerEntry } from '../shared/cognitive-ability/memory-speed/registry-entry'

export const entry = {
  ...buildMemorySpeedRunnerEntry('儿童听觉数字广度', 'forwardNumerator'),
  testType: 'ecab_auditorydigitpair', engineVersion: '1.0.0', scoringVersion: '1.0.0',
}
