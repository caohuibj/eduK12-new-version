import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'gratingorientation',
  taxonomy: {
    label: '指腹光栅方向辨别',
    primary: '01.03',
    secondary: [],
    aliases: ['触觉空间分辨率', '光栅方向任务'],
    rationale: '主试遮挡学生视线，用商用标定光栅依次接触同一食指指腹，让学生二选一报告槽向。',
    metrics: ['thinAccuracy', 'middleAccuracy', 'wideAccuracy'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '主试遮挡学生视线，用商用标定光栅依次接触同一食指指腹，让学生二选一报告槽向。',
  plainAbilityHint: '宽度变化时，学生能否辨别沟槽方向？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '使用槽脊等宽的 0.75、1.25、2.00 mm 光栅，按器材标定的恒定接触力垂直压触约一秒，禁止滑动。每宽度八次，纵横各四次。记录器材编号和施测手。',
  knownLimitations: ['三档离散宽度只能夹定辨别阈值。皮肤状况、接触力和猜测会影响结果。'],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/24454612/'],
  rightsProvenance:
    '本项目编写中文施测指导、观察项目和计分实现。现场器材须由施测机构自行取得合规产品及说明书。',
}
