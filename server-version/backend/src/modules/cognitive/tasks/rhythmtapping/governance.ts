import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'rhythmtapping',
  taxonomy: {
    label: '节拍同步与继续敲击',
    primary: '12.05',
    secondary: [],
    aliases: ['节拍敲击', '同步延续', 'synchronization continuation'],
    rationale: '在外部节拍和无声延续两种条件下记录按键时序。',
    metrics: ['estimatedAsynchronyMs', 'continuationCv'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '在外部节拍和无声延续两种条件下记录按键时序。',
  plainAbilityHint: '跟拍和无声继续时，按键节律如何变化？',
  interactionFamily: 'keypad_sequence',
  rtSensitivity: 'high',
  fineMotorSensitivity: 'high',
  adminScientificNotes:
    '冻结间隔为 450、500 或 550 毫秒。有声段舍去最初两拍，按最近的节拍槽配对，超窗和重复按键单列。静音段仅计算连续槽间隔。',
  knownLimitations: ['音频系统与键盘延迟会影响同步误差。当前仅有软件时钟证据，尚待目标设备实测与儿童试做。'],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/9450308/'],
  rightsProvenance: '程序、中文指导和刺激编排由项目实现。所列研究提供实验范式依据。',
}
