import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'recognitionconfidence',
  taxonomy: {
    label: '再认判断的信心辨别',
    primary: '15.02',
    secondary: [],
    aliases: ['二型ROC', 'type 2 AUC', '再认信心'],
    rationale: '在实际对错相配的旧新再认判断中，比较正确与错误判断的信心等级。',
    metrics: ['type2Auc', 'accuracy'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '在实际对错相配的旧新再认判断中，比较正确与错误判断的信心等级。',
  plainAbilityHint: '信心能区分答对和答错吗？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '每组先看6词，再判断6旧6新。用每个有信心的正确判断与有信心的错误判断两两比较，同档计半；两侧各至少2次才显示二型ROC面积。',
  knownLimitations: [
    '词汇熟悉度、识字和一级再认表现影响机会数，尤其需防止全对时误读。显示下限用于试测，尚无分龄常模。',
  ],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/25076880/'],
  rightsProvenance: '任务材料、交互及中文说明为项目原创。参考文献提供范式依据。',
}
