import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'hanziwordreading',
  taxonomy: {
    label: '分年级汉字字词认读',
    primary: '10.01',
    secondary: [],
    aliases: ['汉字朗读', '口头认读', '识字', '汉字命名', 'Chinese character reading aloud'],
    rationale: '学生现场朗读单字与双字词，教师依冻结读音规则独立编码，可分开统计首次正确、自我纠正、错误和未答。',
    metrics: ['acceptedRate', 'firstCorrectCount', 'selfCorrectedCount'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '由施测教师记录学生看到简体字和词语后能否独立读出。',
  plainAbilityHint: '把看到的字词读出来',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '仅使用已授权教师对指定学生的现场观察入口。每档A、B各含6单字和6词语，体验抽取各3。A/B是备用材料，难度未实测等值。仅由教师面对评分键；不录音、不自动识音。',
  knownLimitations: [
    '主试可听辨程度、普通话背景和所选字词会影响结果。未能确定的口音变体另记。',
    '不测发音速度、朗读韵律、拼音选择；未建立年级诊断界值。',
  ],
  sourceNotes: [
    '中文阅读儿童研究采用分年级单字及双字词无时限口头认读：https://doi.org/10.1007/s11145-024-10552-5',
    'PMID 40281368；本项目自选词表，不复用标准化测验计分表。',
  ],
  rightsProvenance: 'internal-generated',
}
