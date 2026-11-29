import type { CognitiveSeed } from '../../task-seed.types'
import { gradeNames, readingConfig, readingConfigVersion } from './protocol'
import type { GradeBand } from './bank'
export const seeds: CognitiveSeed[] = (Object.keys(gradeNames) as GradeBand[]).map(band => ({
  testType: 'sentencereadingfluency', engineVersion:'1.0.0', scoringVersion:'1.0.0', configVersion:readingConfigVersion(band),
  name: '限时句子默读 · ' + gradeNames[band], status:'DRAFT', config: readingConfig(band, 'standard'),
}))
