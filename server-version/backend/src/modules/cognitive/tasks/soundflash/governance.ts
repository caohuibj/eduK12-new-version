import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'soundflash',
  taxonomy: {
    label: '声诱发闪光整合',
    primary: '01.06',
    secondary: [],
    aliases: ['声诱导闪光', '闪光错觉', 'sound-induced flash illusion'],
    rationale: '在声音与闪光一致、冲突及单通道条件下比较闪光数量报告。',
    metrics: ['fissionDifference', 'fusionDifference'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '在声音与闪光一致、冲突及单通道条件下比较闪光数量报告。',
  plainAbilityHint: '声音数量会改变闪光数量报告吗？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'high',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '每组八种条件各两次，记录声调度时间、实际显示帧回调和作答。相邻双刺激间隔为 83 毫秒，试次间留有间隔。',
  knownLimitations: [
    '浏览器记录的软件时间不等于物理声光起点，各条件机会数少。实体扬声器及显示器时差、听视敏度和年龄均会影响结果。',
  ],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/21884324/'],
  rightsProvenance: '程序、中文指导和刺激编排由项目实现。所列研究提供实验范式依据。',
}
