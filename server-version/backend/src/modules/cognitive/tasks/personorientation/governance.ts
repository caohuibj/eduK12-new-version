import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'personorientation',
  taxonomy: {
    label: '人物与自我定向分测验',
    primary: '16.03',
    secondary: [],
    aliases: ['自身定向', '人物定向'],
    rationale: '在有明确发展评估目的的个别服务中，核实身份与现场熟悉者的关系，分别记录自我及人物定向。',
    metrics: ['independent', 'cued'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '在有明确发展评估目的的个别服务中，核实身份与现场熟悉者的关系，分别记录自我及人物定向。',
  plainAbilityHint: '学生能否确认自身身份及现场熟悉人物的角色？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '先从获授权的现场参照核实本人及确实熟悉的在场者，认可常用称呼。自身身份和熟人关系分别独立询问，必要时依次给予线索与选择。',
  knownLimitations: ['在场者不熟悉时该项目无法判定。语言、关系称谓和作答方式影响解释。'],
  sourceNotes: ['https://apps.who.int/classifications/icfbrowser/Browse.aspx?code=b114'],
  rightsProvenance:
    '本项目编写中文施测指导、观察项目和计分实现。现场器材须由施测机构自行取得合规产品及说明书。',
}
