import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'gradcpt',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    protocolApplicability:
      '310×256 CSS 像素固定图框，800毫秒渐变，完整序列前后各一张边界图。体验版100张（90城市、10山景），研究版300张（268城市、32山景）。逐帧计算透明度，依既有归属算法绑定实测输入，不补造漏帧。',
    knownLimitations: [
      '体验版有10次山景机会，每次占10个百分点；研究版有32次，每次占3.125个百分点。设备、视力和疲劳会影响本次表现；没有同龄常模或临床界值。',
    ],
    evidence: [],
  },
]
