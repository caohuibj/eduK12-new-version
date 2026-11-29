import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'rotationadapt',
  taxonomy: {
    label: '视觉反馈旋转适应',
    primary: '12.06',
    secondary: [],
    aliases: ['指向适应', '旋转视觉反馈', 'visuomotor rotation'],
    rationale: '比较正常反馈、旋转反馈与撤除旋转时的方向误差。',
    metrics: ['adaptationDeg', 'aftereffectDeg'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '比较正常反馈、旋转反馈与撤除旋转时的方向误差。',
  plainAbilityHint: '视觉反馈改变及恢复时，指向方向怎样变化？',
  interactionFamily: 'position_selection',
  rtSensitivity: 'high',
  fineMotorSensitivity: 'high',
  adminScientificNotes:
    '四次基线、十二次旋转、四次撤除，每个四次段均衡四个方向。反馈旋转为左或右 30 度，按扰动方向统一误差符号。',
  knownLimitations: [
    '只适用遮挡手部的鼠标或数位笔装置。浏览器轨迹为归一化操作区坐标，尚待目标装置误差与重复性校准。',
  ],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/15586275/'],
  rightsProvenance: '程序、中文指导和刺激编排由项目实现。所列研究提供实验范式依据。',
}
