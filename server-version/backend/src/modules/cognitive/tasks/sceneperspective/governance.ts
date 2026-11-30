import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'sceneperspective',
  taxonomy: {
    label: '场景视角选择',
    primary: '02.04',
    secondary: [],
    aliases: ['空间视角转换', '场景视角采择', '他人视角', '自我中心干扰', 'Spatial perspective taking'],
    rationale:
      '同一组物体保持不动，只改变取景位置，按真实观察角度报告正确率；转换题另计算误选自身原视图的比例。',
    metrics: ['zeroAccuracy', 'quarterAccuracy', 'oppositeAccuracy', 'selfChoiceRate'],
    reviewedVersions: {
      '1.0.0/1.0.0': null,
    },
  },
  educationalPurpose: '观察桌面上三个物体，想象走到相机的位置，从四幅图中选出相机朝桌子中央拍到的场景。',
  plainAbilityHint: '从指定观察位置想象空间关系',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '同一组物体保持不动，只改变取景位置，按真实观察角度报告正确率；转换题另计算误选自身原视图的比例。',
  knownLimitations: [
    '地图理解、三维图形和近大远小的辨认都会影响成绩。数据描述本次三个物体和四个观察位置的任务。',
    '未完成本版儿童试测、可靠性或年龄常模审定。',
  ],
  sourceNotes: [
    'Frick, Möhring & Newcombe (2014). Picturing perspectives: development of perspective-taking abilities in 4- to 8-year-olds. PMID 24817860.',
  ],
  rightsProvenance: '项目原创参数化地图和四视点SVG；无第三方图片。',
}
