import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'picturewriting',
  taxonomy: {
    label: '图序引导中文短文写作',
    primary: '10.05',
    secondary: [],
    aliases: ['短文写作', '图序作文', 'written narrative'],
    rationale: '根据原创图序独立写作，按内容、组织与表达评分，保留手写或键入方式。',
    metrics: ['content', 'organization', 'language'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '根据原创图序独立写作，按内容、组织与表达评分，保留手写或键入方式。',
  plainAbilityHint: '图序短文写出了哪些事件和联系？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '根据原创图序独立写作，按内容、组织与表达评分，保留手写或键入方式。两份评分单各用独立匿名代码，相差超过 1 分的维度单列供复核。',
  knownLimitations: [
    '两位评分人以去标识作品按锚点独立判定，由负责主试录入。语言接触、输入方式和评分者判断会影响结果；模拟样例仅验证流程，尚无真实评分者信度或年龄常模。',
  ],
  sourceNotes: ['https://pmc.ncbi.nlm.nih.gov/articles/PMC4350372/'],
  rightsProvenance: '提示、图序、中文评分锚点和示范材料均为项目原创。文献提供任务方法依据。',
}
