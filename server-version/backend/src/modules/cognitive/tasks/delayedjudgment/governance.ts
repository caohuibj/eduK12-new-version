import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'delayedjudgment',
  taxonomy: {
    label: '延迟学习判断',
    primary: '15.03',
    secondary: [],
    aliases: ['JOL', '延迟学习预测', 'judgment of learning'],
    rationale: '将每一条延迟、仅有线索的学习判断与同一项目的实际线索回忆配对。',
    metrics: ['predictionAuc', 'recallRate'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '将每一条延迟、仅有线索的学习判断与同一项目的实际线索回忆配对。',
  plainAbilityHint: '预估能想起的词，后来想起了吗？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '每组6对；学完后有12秒间隔，打乱预测顺序，再经3秒转换进入独立回忆。用正确与未能回忆两类预测等级求秩面积，同级计半，每类至少2项。',
  knownLimitations: [
    '识字、中文输入、配对难度与延迟长度都会影响表现。结果描述本次预测的区分度，尚待儿童试测。',
  ],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/1495399/'],
  rightsProvenance: '任务材料、交互及中文说明为项目原创。参考文献提供范式依据。',
}
