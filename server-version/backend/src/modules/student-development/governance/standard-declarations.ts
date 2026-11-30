import type { StandardCombinationEntryProduct } from '../../assessment-governance/tool-entry-policy'

type ExactStandardDeclaration = {
  releaseKey: string
  combinationHash: string
  contentHash: string
  versions: { content: string; parameters: string; report: string }
  declaredEntries: readonly StandardCombinationEntryProduct[]
}

// Repository snapshot verified against devkit 07. No intake path selects
// a substitute combination if the recorded fingerprint or scope changes.
export const developmentStandardDeclarations = {
  who5: {
    releaseKey: 'who5-2026-11',
    combinationHash: '35bd25858128fe23ac246f62fa243ba92f73030866031225fa97ea2afb6ecffe',
    contentHash: 'fb2b137e47c50d8a8139db5c4fed8b81363d66f7a268dea32cff4e8f33dc6664',
    versions: { content: '1.0.0', parameters: '1.1.0-who2024', report: '1.1.0-student' },
    declaredEntries: ['TRAINING'],
  },
  academic_self_concept_chinese_zh_cn: {
    releaseKey: 'asc-zh-2026-11',
    combinationHash: '279fc3cbb6fb74490b26caa8e41565f005cf6504a3673469ecadf92016dad4a2',
    contentHash: '10cef65ad9eb89761ea5c6806fdf9c707951d798ac0c34b185ea849ae15f9367',
    versions: { content: '1.0.0', parameters: '1.1.0-estimate', report: '1.3.1-student' },
    declaredEntries: ['TRAINING', 'SURVEY', 'SCHOOL'],
  },
} as const satisfies Record<string, ExactStandardDeclaration>
