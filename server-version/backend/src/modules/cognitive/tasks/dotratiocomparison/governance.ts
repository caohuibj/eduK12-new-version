import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'dotratiocomparison',
  taxonomy: {
    label: '双点阵数量比辨别',
    primary: '11.01',
    secondary: [],
    aliases: ['近似数量系统', '点阵数量比较', '非符号数量感', 'ANS', 'dot ratio comparison'],
    rationale: '短呈现下非符号数量比辨别。短暂看左右两组点，点消失后选择刚才点数更多的一边。',
    metrics: ['halfAccuracy', 'twoThirdsAccuracy', 'threeQuartersAccuracy'],
    reviewedVersions: {
      '1.0.0/1.0.0': null,
    },
  },
  educationalPurpose: '短暂看左右两组点，点消失后选择刚才点数更多的一边。',
  plainAbilityHint: '短呈现下非符号数量比辨别',
  interactionFamily: 'button_choice',
  rtSensitivity: 'high',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '固定500毫秒注视后同时呈现两点阵约250毫秒，消失后限4秒响应。记录逐帧间隔、实际曝光、漏答和中断。交叉三种数量比、四种点大小/总面积关系及左右侧，并改变较多点阵的占据范围。',
  knownLimitations: [
    '仅靠单点较小、等大时选左的策略也可得62.5%，需跨条件解释。',
    '屏幕刷新、对比度、观察距离及视觉空间策略影响表现。',
    '本地儿童试测、跨设备等值与年龄常模尚待完成。',
  ],
  sourceNotes: [
    'DeWind 等，2015，Modeling the approximate number system to quantify the contribution of visual stimulus features. https://pubmed.ncbi.nlm.nih.gov/26056747/',
    'Gebuis 与 Reynvoet，2011，Generating nonsymbolic number stimuli. https://pubmed.ncbi.nlm.nih.gov/21512872/',
  ],
  rightsProvenance: '本项目程序按固定种子生成几何刺激，无第三方题本或图像。',
}
