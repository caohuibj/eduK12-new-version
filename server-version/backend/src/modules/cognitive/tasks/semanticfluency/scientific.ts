import type { CognitiveGovernanceV1 } from '../../onboarding/governance'

export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    "schemaVersion": 1,
    "testType": "semanticfluency",
    "engineVersion": "1.0.1",
    "scoringVersion": "1.0.0",
    "declaredMaturity": "PILOT",
    "claimScope": null,
    "protocolApplicability": "",
    "knownLimitations": [],
    "evidence": []
  }
]
scientificGovernance.push({ ...scientificGovernance[0], engineVersion: '1.1.0', scoringVersion: '1.1.0',
  knownLimitations: ['冻结词表只支持初步匹配；未收录的词需由主试判断，类别熟悉度和打字速度均影响产出。'] })
