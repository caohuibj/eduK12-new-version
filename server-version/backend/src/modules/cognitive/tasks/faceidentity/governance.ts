import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'faceidentity',
  taxonomy: {
    label: '跨视角陌生面孔匹配',
    primary: '13.01',
    secondary: [],
    aliases: ['同人异人判断', 'unfamiliar face matching', '跨视角人脸匹配'],
    rationale: '在正面和侧转的陌生虚拟面孔间进行同时身份匹配。',
    metrics: ['sameHitRate', 'falseMatchRate'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '在正面和侧转的陌生虚拟面孔间进行同时身份匹配。',
  plainAbilityHint: '换一个角度，还能认出同一张脸吗？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '每组八次同时匹配，平衡同人和异人、左转和右转以及正面图在屏幕的哪一边。一次会话内每个身份只进入一对正式材料。',
  knownLimitations: [
    '合成面孔采用相同的照明、表情、底色和造型条件；由几何参数确定同一性，真实人脸泛化及年龄适用性待检验。',
  ],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/20160307/'],
  rightsProvenance:
    '身份为程序原创参数组合。基础几何和形态变换出自固定版本 MakeHuman CC0 资产，图片均由本项目离线渲染，未使用真人肖像。',
}
