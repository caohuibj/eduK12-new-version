import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'modelconstruction',
  taxonomy: {
    label: '按模型进行空间构造',
    primary: '02.02',
    secondary: [],
    aliases: ['积木构造', '实体模型复制'],
    rationale: '主试在带方向标记的三乘三底板上摆出模型。学生用相同方块在另一底板复制，完成后逐格记录层高。',
    metrics: ['positionRate', 'relationRate', 'exactModels'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose:
    '主试在带方向标记的三乘三底板上摆出模型。学生用相同方块在另一底板复制，完成后逐格记录层高。',
  plainAbilityHint: '看着实体模型时，学生能复现哪些位置和空间关系？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'high',
  adminScientificNotes:
    '使用边长约 25 mm 的同色方块和两块相同 3×3 底板。主试按指定层高摆好模型，全程保持可见、两板朝向相同。记录学生模型的全部九格。',
  knownLimitations: ['比较受视角、构件尺寸和手部操作影响。只解释这些原创模型上的表现。'],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/24112041/'],
  rightsProvenance:
    '本项目编写中文施测指导、观察项目和计分实现。现场器材须由施测机构自行取得合规产品及说明书。',
}
