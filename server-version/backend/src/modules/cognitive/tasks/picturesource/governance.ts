import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'picturesource',
  taxonomy: {
    label: '图片来源记忆',
    primary: '06.01',
    secondary: [],
    aliases: ['来源监控', '图册记忆', 'source memory'],
    rationale: '将物品旧新再认与已认出旧图的来源识别分别计分。',
    metrics: ['sourceAccuracy', 'hitRate', 'falseAlarmRate'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '将物品旧新再认与已认出旧图的来源识别分别计分。',
  plainAbilityHint: '认出了图片，还记得它来自哪里吗？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '每组4张旧图各册2张，混入4张新图。来源位置随种子变化，新图误认单独统计。条件来源率的分母仅为正确认出的旧图，至少2张才显示。',
  knownLimitations: [
    '熟悉度、先做过相同图库的其他任务和正确认出旧图的数量会影响结果。适用于能看清线图并理解册名的学生。',
  ],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/11163604/'],
  rightsProvenance: '使用项目自有原创建物线图，册名、序列和说明原创。',
}
