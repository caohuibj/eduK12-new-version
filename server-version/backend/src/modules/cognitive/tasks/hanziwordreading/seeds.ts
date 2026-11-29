import type { CognitiveSeed } from '../../task-seed.types'
import { makeConfig, configVersionFor, bandKeys, forms } from './protocol'
import { gradeNames } from './bank'
export const seeds: CognitiveSeed[] = bandKeys.flatMap((b) =>
  forms.map((form) => ({
    testType: 'hanziwordreading',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: configVersionFor(b, form),
    name: '汉字字词认读 · ' + gradeNames[b] + ' · ' + form + '卷',
    status: 'DRAFT' as const,
    config: makeConfig(b, form, 'standard'),
  })),
)
