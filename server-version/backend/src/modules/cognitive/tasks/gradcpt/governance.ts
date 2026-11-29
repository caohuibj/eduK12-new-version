import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'gradcpt',
  taxonomy: {
    label: '渐变持续操作',
    primary: '03.02',
    secondary: [],
    aliases: ['gradCPT', '渐变持续注意', '持续操作', 'Gradual-onset continuous performance task'],
    rationale: '需在不间断的城市与山景渐变中维持既定按键规则，分别观察漏答、误按及个体内正确反应用时波动。',
    metrics: ['omissionRate', 'falseAlarmRate', 'medianRtMs', 'rtSdMs'],
    reviewedVersions: {
      '1.0.0/1.0.0': null,
    },
  },
  educationalPurpose:
    '需在不间断的城市与山景渐变中维持既定按键规则，分别观察漏答、误按及个体内正确反应用时波动。',
  plainAbilityHint: '城市照片渐渐出现时按一下，山景照片出现时忍住不按。每次按后松开。',
  interactionFamily: 'incremental_button',
  rtSensitivity: 'high',
  fineMotorSensitivity: 'moderate',
  adminScientificNotes:
    '310×256 CSS 像素固定图框，800毫秒渐变，完整序列前后各一张边界图。体验版100张（90城市、10山景），研究版300张（268城市、32山景）。逐帧计算透明度，依既有归属算法绑定实测输入，不补造漏帧。',
  knownLimitations: [
    '体验版有10次山景机会，每次占10个百分点；研究版有32次，每次占3.125个百分点。设备、视力和疲劳会影响本次表现；没有同龄常模或临床界值。',
  ],
  sourceNotes: [
    'Esterman et al., 2013, https://pubmed.ncbi.nlm.nih.gov/23299180/ ；历史本仓候选1388d5db，TestMyBrain 2024 Apr24 版本，https://github.com/manybrainsproject/TestMyBrainCodeRepo/tree/ec09ea0d35779bb39997131313dfd1380ee34922/TMB_Tests/TMB_GradCPT',
  ],
  rightsProvenance:
    '原图 Esterman & DeGutis，CC BY-SA 4.0；固定序列和适配归属算法 LGPL-3.0，原图、源码、许可及逐文件摘要随包。',
}
