import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'gestureimitation',
  taxonomy: {
    label: '有意义与无意义手势模仿',
    primary: '12.01',
    secondary: [],
    aliases: ['手势模仿', '动作模仿'],
    rationale: '主试按标准脚本示范，学生观察后模仿，两位现场观察者独立记录手形、方向和顺序。',
    metrics: ['meaningfulAccuracy', 'novelAccuracy', 'agreement'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '主试按标准脚本示范，学生观察后模仿，两位现场观察者独立记录手形、方向和顺序。',
  plainAbilityHint: '模仿熟悉和陌生手势时，哪些动作特征得以保留？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '主试坐在同侧，使用同侧手，从统一起始位示范一次。两位不同观察者独立在空白评分纸上按三个维度记对错，禁止协商后补记。',
  knownLimitations: ['陌生手势的意义依文化而变，身体活动范围及示范一致性会影响评分。'],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/28024255/'],
  rightsProvenance:
    '本项目编写中文施测指导、观察项目和计分实现。现场器材须由施测机构自行取得合规产品及说明书。',
}
