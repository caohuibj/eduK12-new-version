import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'timeorientation',
  taxonomy: {
    label: '现实时间定向分测验',
    primary: '16.01',
    secondary: [],
    aliases: ['日期定向', '星期定向'],
    rationale:
      '在有明确发展评估目的的个别服务中，主试核实当地时间，分别询问日期和星期，登记首次回答及所需提示。',
    metrics: ['independent', 'cued', 'dateErrorDays'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose:
    '在有明确发展评估目的的个别服务中，主试核实当地时间，分别询问日期和星期，登记首次回答及所需提示。',
  plainAbilityHint: '在核实的当地时间下，学生能独立说出日期和星期吗？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '确认真实对象和发展评估用途，移开可见日历。按施测地时区核实日期，先无提示询问，再按先一般线索、后选项的顺序询问未答对的项目。',
  knownLimitations: ['相邻日期跨午夜、语言或日历经验可能影响作答。试测没有年龄常模。'],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/9630156/'],
  rightsProvenance:
    '本项目编写中文施测指导、观察项目和计分实现。现场器材须由施测机构自行取得合规产品及说明书。',
}
