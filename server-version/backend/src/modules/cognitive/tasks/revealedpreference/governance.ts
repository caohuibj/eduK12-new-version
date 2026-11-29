import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'revealedpreference',
  taxonomy: {
    label: '奖励组合的显示偏好选择',
    primary: '14.01',
    secondary: [],
    aliases: ['GARP', '显示偏好', '预算选择'],
    rationale: '在不同价格与预算下观察两种虚拟奖励的实际组合选择及其一致性。',
    metrics: ['garpViolations', 'repeatConsistency'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '在不同价格与预算下观察两种虚拟奖励的实际组合选择及其一致性。',
  plainAbilityHint: '预算变化时，选择是否一致？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '每组8轮含两种重复预算。用实际支出而非预算上限构造直接显示偏好，求传递闭包。可达有序对在反向严格便宜时计GARP违反。同一组内比较。',
  knownLimitations: [
    '适用于理解整数价格和预算的学生。有限的虚拟商品、离散单位及偏好稳定假设影响解释；违反次数不能评定个人决策优劣。',
  ],
  sourceNotes: ['https://doi.org/10.1257/aer.91.5.1539'],
  rightsProvenance: '任务材料、交互及中文说明为项目原创。参考文献提供范式依据。',
}
