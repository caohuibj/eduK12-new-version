import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'referentialcommunication',
  taxonomy: {
    label: '共同知识下的指称沟通',
    primary: '13.05',
    secondary: [],
    aliases: ['指称沟通', '共同视角', 'director task'],
    rationale: '根据发话人所在位置和共享视野解释指称，分开记录听从非社会规则时的表现。',
    metrics: ['speakerIntrusionRate', 'ruleIntrusionRate'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '根据发话人所在位置和共享视野解释指称，分开记录听从非社会规则时的表现。',
  plainAbilityHint: '你能按对方看到的物品作选择吗？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '同等格数、背板和物品类别下，交叉安排同伴指令与非社会规则、背板诱项冲突与无冲突、最大与最小要求。每组八次选择。',
  knownLimitations: [
    '规则保持、视觉搜索和物品大小辨别会影响作答。区组内机会有限，分母随材料中断变化；两种条件的差异不宜单独解释为社会能力。',
  ],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/20136929/'],
  rightsProvenance: '货架布局、线图、参数和中文指令均为项目原创。研究文献仅用于构念与范式依据。',
}
