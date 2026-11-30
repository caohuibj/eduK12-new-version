import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'picturenarration',
  taxonomy: {
    label: '无字图序口头叙事',
    primary: '09.07',
    secondary: [],
    aliases: ['口头叙事', '叙事宏观结构', 'wordless picture narrative'],
    rationale: '看四幅无字图后独立讲述，按目标、尝试、结果与前后连贯性评分。',
    metrics: ['structure', 'sequence', 'causal'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '看四幅无字图后独立讲述，按目标、尝试、结果与前后连贯性评分。',
  plainAbilityHint: '讲出的故事有哪些结构和衔接？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '看四幅无字图后独立讲述，按目标、尝试、结果与前后连贯性评分。两份评分单各用独立匿名代码，相差超过 1 分的维度单列供复核。',
  knownLimitations: [
    '两位评分人以去标识作品按锚点独立判定，由负责主试录入。语言接触、输入方式和评分者判断会影响结果；模拟样例仅验证流程，尚无真实评分者信度或年龄常模。',
  ],
  sourceNotes: ['https://zaspil.leibniz-zas.de/article/view/569'],
  rightsProvenance: '提示、图序、中文评分锚点和示范材料均为项目原创。文献提供任务方法依据。',
}
