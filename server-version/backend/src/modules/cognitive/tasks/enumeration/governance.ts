import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'enumeration',
  taxonomy: {
    label: '短时点数判断', primary: '11.01', secondary: [],
    aliases: ['点阵估数', '非符号数量估计', '瞬时点数估计', 'Enumeration', 'Masked numerosity estimation'],
    rationale: '短时呈现5–9个无符号圆点并掩蔽，以有效作答的完全相符比例、绝对偏差和方向偏差描述数量估计。',
    metrics: ['overallAccuracy', 'meanAbsoluteError', 'signedMeanError'], reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '白色圆点一闪而过，黑白花纹消失后报告刚才看到的数量。',
  plainAbilityHint: '短时看到一组点时对数量的估计',
  interactionFamily: 'position_selection', rtSensitivity: 'low', fineMotorSensitivity: 'moderate',
  adminScientificNotes: '正式点数5至9，50毫秒名义呈现后掩蔽，按完整记录计算误差，正值为多报。参照Adolphe等（2022）短时点数任务，体验版和浏览器实现均为项目适配。',
  knownLimitations: ['视角依据被试用实体尺和观看距离自行校准，显示帧只记录浏览器回调。', '圆点数量与总白色面积相关；本测验不估算韦伯分数、快速感数量范围或发展年龄。'],
  sourceNotes: ['Adolphe et al. (2022), §2.4.2, https://doi.org/10.3389/fpsyg.2022.880375', 'flowersteam/cognitive-testbattery 58ba32fa8b: js/app_enumeration/config.js；点阵和掩蔽均由本项目代码现场绘制。'],
  rightsProvenance: 'internal-generated',
}
