import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'hierarchicalshift',
  taxonomy: {
    label: '整体与局部目标交替搜索',
    primary: '03.06',
    secondary: [],
    aliases: ['整体局部层级加工', 'Navon', 'global-local attention switching', '层级图形注意交替'],
    rationale:
      '固定圆方反应映射，仅改变需要判断整体轮廓还是组成它的小形状；分别比较转向同一层级与重复该层级。',
    metrics: ['toGlobalCostMs', 'toLocalCostMs', 'globalSwitchAccuracy', 'localSwitchAccuracy'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '在同一组合图里按提示转换观察整体与细节的注意。',
  plainAbilityHint: '根据提示转换观察层级',
  interactionFamily: 'button_choice',
  rtSensitivity: 'high',
  fineMotorSensitivity: 'moderate',
  adminScientificNotes:
    '各17题组以引入题起始，其余16题均衡相邻两题的层级与按键。两方向分别对比，并分层控制正确按键重复。',
  knownLimitations: [
    '提示解读、层级形状辨认和动作切换共同影响结果。',
    '短版时间差对遗漏、少数试次和设备敏感，缺少足够同类记录时留空。',
  ],
  sourceNotes: [
    'Navon (1977), Forest before trees: The precedence of global features in visual perception. https://doi.org/10.1016/0010-0285(77)90012-3',
    '整体/局部水平的注意切换研究 https://pmc.ncbi.nlm.nih.gov/articles/PMC7764214/',
  ],
  rightsProvenance: '项目原创复合圆方几何图、指导语与平衡序列。',
}
