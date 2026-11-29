import type { CognitiveGovernanceV1 } from '../../onboarding/governance'

export const scientificGovernance: CognitiveGovernanceV1[] = [{
  schemaVersion: 1, testType: 'ant', engineVersion: '2.0.0', scoringVersion: '2.0.0',
  declaredMaturity: 'PILOT', claimScope: null, evidence: [],
  protocolApplicability: '能辨认箭头、理解左右并独立通过练习的参与者。面向学龄儿童试测，未建立分年龄参考。',
  knownLimitations: [
    '位置提示始终有效，只能描述有效提示带来的定向收益。没有无效提示，不能分离注意脱离。',
    '本地浏览器箭头刺激和设备计时未经实验室视角、物理显示或按键延迟校准。不同设备、题量及输入方式不直接比较。',
    '差值的重测信度、中文学龄适用性与区分效度尚待实测。差值可负，单次结果不能用于诊断、筛查或排名。',
  ],
}]
