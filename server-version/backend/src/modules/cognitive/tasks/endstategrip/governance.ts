import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'endstategrip',
  taxonomy: {
    label: '终态舒适性抓握规划',
    primary: '12.02',
    secondary: [],
    aliases: ['终态舒适效应', '抓握计划'],
    rationale: '学生用指定手从水平支架取双色杆，将指定颜色端向下插入底座。主试先记初始拇指朝向，再看最终姿势。',
    metrics: ['redPlanRate', 'bluePlanRate', 'regrips'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose:
    '学生用指定手从水平支架取双色杆，将指定颜色端向下插入底座。主试先记初始拇指朝向，再看最终姿势。',
  plainAbilityHint: '学生是否在起手时就为最后的姿势作了准备？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'high',
  adminScientificNotes:
    '用同一根 25 cm 长、约 2.5 cm 直径的轻杆及匹配底座。固定支架高度、身体中线和杆的左右颜色，逐次按指令换目标端。记录实际施测手。',
  knownLimitations: ['该装置上的拇指朝上只是终态舒适的操作定义。握力、关节活动和杆的摆放均影响表现。'],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/20371425/'],
  rightsProvenance:
    '本项目编写中文施测指导、观察项目和计分实现。现场器材须由施测机构自行取得合规产品及说明书。',
}
