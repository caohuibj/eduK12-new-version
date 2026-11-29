import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'alternativeuses',
  taxonomy: {
    label: '多种用途与方案生成',
    primary: '08.06',
    secondary: [],
    aliases: ['替代用途', '发散思维', 'alternative uses'],
    rationale:
      '固定两分钟面向日常物品提出不同用法；逐条排除重复、离题和不可实施的想法，计算有效数、类别数和题目特定新意。',
    metrics: ['fluency', 'flexibility', 'originality'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose:
    '固定两分钟面向日常物品提出不同用法；逐条排除重复、离题和不可实施的想法，计算有效数、类别数和题目特定新意。',
  plainAbilityHint: '提出了多少种切实不同的用途？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '固定两分钟面向日常物品提出不同用法；逐条排除重复、离题和不可实施的想法，计算有效数、类别数和题目特定新意。两份评分单各用独立匿名代码，相差超过 1 分的维度单列供复核。',
  knownLimitations: [
    '两位评分人以去标识作品按锚点独立判定，由负责主试录入。语言接触、输入方式和评分者判断会影响结果；模拟样例仅验证流程，尚无真实评分者信度或年龄常模。',
  ],
  sourceNotes: [
    'https://www.oecd.org/en/publications/pisa-2022-assessment-and-analytical-framework_dfe0bf9c-en/full-report/component-5.html',
  ],
  rightsProvenance: '提示、图序、中文评分锚点和示范材料均为项目原创。文献提供任务方法依据。',
}
