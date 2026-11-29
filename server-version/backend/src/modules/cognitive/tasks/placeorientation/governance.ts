import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'placeorientation',
  taxonomy: {
    label: '现实场所定向分测验',
    primary: '16.02',
    secondary: [],
    aliases: ['地点定向', '环境定向'],
    rationale: '在有明确发展评估目的的个别服务中，现场核实所在建筑的用途和所在房间的功能，再询问学生。',
    metrics: ['independent', 'cued'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '在有明确发展评估目的的个别服务中，现场核实所在建筑的用途和所在房间的功能，再询问学生。',
  plainAbilityHint: '学生能独立判断自己所处的真实场所吗？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '主试先核实此处真实位置及可接受的别称，在纸上备好答案。先开放询问，再给功能线索，最后给备选项，仅登记达到正确的提示级别。',
  knownLimitations: ['首次到访及场所称谓差异会影响作答。结果只反映本次场景。'],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/9630156/'],
  rightsProvenance:
    '本项目编写中文施测指导、观察项目和计分实现。现场器材须由施测机构自行取得合规产品及说明书。',
}
