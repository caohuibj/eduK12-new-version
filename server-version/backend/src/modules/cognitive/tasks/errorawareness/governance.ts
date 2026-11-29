import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'errorawareness',
  taxonomy: {
    label: '反馈前错误觉察',
    primary: '15.04',
    secondary: [],
    aliases: ['错误意识', '自我错误识别', 'error awareness', 'error signaling'],
    rationale: '实际方向错误发生后，观察学生能否在外部反馈前觉察，同时记录误把正确选择当成错误的次数。',
    metrics: ['detectionRate', 'falseAlarmRate'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '实际方向错误发生后，观察学生能否在外部反馈前觉察，同时记录误把正确选择当成错误的次数。',
  plainAbilityHint: '刚按错时，自己察觉到了吗？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'high',
  fineMotorSensitivity: 'moderate',
  adminScientificNotes:
    '先限时判断中央箭头方向，再在4秒内判断刚才选错、选对或不能确定。正式阶段不显示答案；未选方向直接进入下一题。对实际错误和实际正确分别计数。明确表示不能确定归为没有标记错误；判断屏延迟超过250毫秒、超时或中断的判断另计。每类实际机会至少4次才显示相应比率。',
  knownLimitations: [
    '错误发生率、对按键的熟悉程度及倾向报告错误的程度影响结果。试测显示下限为每类4次机会，尚待儿童分龄试测及信度研究。',
  ],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/16024258/'],
  rightsProvenance: '原创箭头序列、教学示例与中文说明。文献仅用于范式和计分依据。',
}
