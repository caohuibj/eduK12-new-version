import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'nineholepeg',
  taxonomy: {
    label: '九孔插板手部灵巧测验',
    primary: '12.03',
    secondary: [],
    aliases: ['九孔柱', '9HPT', '手部灵巧性'],
    rationale: '在九孔插板上单手逐根插满九孔，再逐根取回容器。左右手分别计时。',
    metrics: ['leftSeconds', 'rightSeconds', 'drops'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '在九孔插板上单手逐根插满九孔，再逐根取回容器。左右手分别计时。',
  plainAbilityHint: '左右手完成同一插取任务各需多久？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'high',
  adminScientificNotes:
    '使用同一型号的标准九孔插板、原配九根插柱、收纳盘和秒表。记录型号及器材版本，按厂家规范定位；每次单手连续完成插入和取回，记录掉落。',
  knownLimitations: ['不同板型、计时起止及手部活动限制影响可比性。时间仅代表本设备与该完整回合。'],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/10883762/'],
  rightsProvenance:
    '本项目编写中文施测指导、观察项目和计分实现。现场器材须由施测机构自行取得合规产品及说明书。',
}
