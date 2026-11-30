import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'creativerevision',
  taxonomy: {
    label: '创意评鉴与方案修订',
    primary: '08.07',
    secondary: [],
    aliases: ['方案改进', '创意评价', 'evaluate and improve ideas'],
    rationale: '指出现有方案的一处不足并提交改法和理由。分别评价适切性、实质改进与题目特定新意。',
    metrics: ['fit', 'improvement', 'originality'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '指出现有方案的一处不足并提交改法和理由。分别评价适切性、实质改进与题目特定新意。',
  plainAbilityHint: '修改是否解决了原方案的问题？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '指出现有方案的一处不足并提交改法和理由。分别评价适切性、实质改进与题目特定新意。两份评分单各用独立匿名代码，相差超过 1 分的维度单列供复核。',
  knownLimitations: [
    '两位评分人以去标识作品按锚点独立判定，由负责主试录入。语言接触、输入方式和评分者判断会影响结果；模拟样例仅验证流程，尚无真实评分者信度或年龄常模。',
  ],
  sourceNotes: [
    'https://www.oecd.org/en/publications/pisa-2022-assessment-and-analytical-framework_dfe0bf9c-en/full-report/component-5.html',
  ],
  rightsProvenance: '提示、图序、中文评分锚点和示范材料均为项目原创。文献提供任务方法依据。',
}
