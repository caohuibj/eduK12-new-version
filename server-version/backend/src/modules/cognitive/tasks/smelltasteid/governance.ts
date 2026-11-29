import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'smelltasteid',
  taxonomy: {
    label: '实体气味与味质辨识',
    primary: '01.04',
    secondary: [],
    aliases: ['气味识别', '味条', '基本味质'],
    rationale: '分别呈现四种编号气味材料和四种味条，每次从本通道的四个熟悉名称中选择。',
    metrics: ['odorAccuracy', 'tasteAccuracy'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '分别呈现四种编号气味材料和四种味条，每次从本通道的四个熟悉名称中选择。',
  plainAbilityHint: '学生能否分别辨出气味和味质？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '使用适龄且按说明书准备的商用品；核对批号、效期、禁忌和名称熟悉度。气味按说明间隔，味条单次使用，按说明用水清口。中止或未提供的项目单记。',
  knownLimitations: ['鼻塞、口腔状态、近期饮食、熟悉度和材料老化均可改变表现。'],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/29730147/'],
  rightsProvenance:
    '本项目编写中文施测指导、观察项目和计分实现。现场器材须由施测机构自行取得合规产品及说明书。',
}
