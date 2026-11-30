import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
import { binKeys } from './metric-info'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'perceptual-confidence',
  taxonomy: { label: '知觉判断与信心', primary: '15.01', secondary: [],
    aliases: ['把握程度', '知觉信心', '信心判断', 'Perceptual Confidence', 'Perceptual Metacognition'],
    rationale: '先判断哪侧有条纹，再报告自己的把握。将同一道题的客观正误和四档信心配对，比较各档题数与正确率。',
    metrics: ['pairedCount', ...binKeys], reviewedVersions: { '1.0.0/1.0.0': null } },
  educationalPurpose: '看两块灰色图案，判断竖条纹在哪一侧，再说说自己有多大把握。',
  plainAbilityHint: '判断后的把握感与实际正误之间的对应', interactionFamily: 'button_choice', rtSensitivity: 'moderate', fineMotorSensitivity: 'low',
  adminScientificNotes: '旧候选 0.1.0 的 60/300 题、噪声和信号生成法、重复均衡区组、200 毫秒呈现和逐题双阶段反应进入 1.0.0。体验 12 题为新增试用安排。显示器与观看距离未经物理校准。',
  knownLimitations: ['单次记录受刺激强度、设备、疲劳和各档样本量影响。', '信心为序数；无年龄常模、概率校准偏差或个体元认知效率指标。'],
  sourceNotes: ['ExpFactory perceptual_metacognition, experiment.js @49b8123f18b26d94dfc010bb8a6ec7458b265e2e；致谢见 NOTICE。',
    '项目候选 perceptual-confidence @273c1290ce02791496d30517a2eddc9250d7d1d3。', 'Fleming & Lau (2014), How to measure metacognition. doi:10.3389/fnhum.2014.00443.'],
  rightsProvenance: '项目代码生成灰噪声与正弦条纹，无第三方图片或题库；来源许可见任务 NOTICE。',
}
