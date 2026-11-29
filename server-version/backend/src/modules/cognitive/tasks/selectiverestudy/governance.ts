import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'selectiverestudy',
  taxonomy: {
    label: '限时自选重学',
    primary: '15.05',
    secondary: [],
    aliases: ['自选重学', '学习调节', 'self-regulated restudy'],
    rationale: '在相等时间和重学机会下记录实际分配，再比较自选与指定条件的前后回忆变化。',
    metrics: ['gainDifference', 'weakPicks'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '在相等时间和重学机会下记录实际分配，再比较自选与指定条件的前后回忆变化。',
  plainAbilityHint: '怎样分配有限的重学时间？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '每组含两个四词对条件，组内词对不重合。每边三个时段，各3秒选择或预告及1.8秒呈现。自选可重复；固定安排无放回。条件先后跨种子配平，后续组交替。',
  knownLimitations: ['材料难度、输入与内容熟悉度可能影响差值。小样本内的收益差不能单独归因于学习策略。'],
  sourceNotes: ['https://www.sciencedirect.com/science/article/pii/S0749596X04001330'],
  rightsProvenance: '任务材料、交互及中文说明为项目原创。参考文献提供范式依据。',
}
