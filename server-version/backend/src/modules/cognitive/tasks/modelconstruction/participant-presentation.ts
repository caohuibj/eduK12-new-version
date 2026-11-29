import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, unit, explanation]) => [
    k,
    {
      label,
      ...(unit === 'score'
        ? { displayUnit: k.endsWith('Seconds') ? '秒' : k.endsWith('Mm') ? 'mm' : '天' }
        : { valueUnit: unit }),
      explanation,
    },
  ]),
)
const title = '按模型进行空间构造'
const question = '看着实体模型时，学生能复现哪些位置和空间关系？'
const construct = '主试在带方向标记的三乘三底板上摆出模型。学生用相同方块在另一底板复制，完成后逐格记录层高。'
const disclaimer = '比较受视角、构件尺寸和手部操作影响。只解释这些原创模型上的表现。'
const nextStep = '分别查看目标位置匹配、相邻关系和整体结构完整性。'
function profile(profileLabel: string, n: number) {
  return {
    tier: 'PILOT' as const,
    profileLabel,
    showProductIndex: false,
    participantConclusion: construct,
    reportCaveats: ['本档共' + n + '份正式材料。', disclaimer],
  }
}
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'modelconstruction',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title,
    metrics,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    disclaimer,
    practicalTips: [nextStep],
    suppressTips: false,
    protocols: {
      experience: profile('体验版', 1),
      standard: profile('标准版', 2),
      research: profile('科研版', 3),
    },
    reportReading: {
      version: '3.0.0',
      title: question,
      introduction:
        '主试在带方向标记的三乘三底板上摆出模型。学生用相同方块在另一底板复制，完成后逐格记录层高。',
      summary: {
        template: '有效观察 {validItems} 项，未能观察 {unavailable} 项，中断材料 {interrupted} 份。',
        metricKeys: ['validItems', 'unavailable', 'interrupted'],
      },
      studentMetricKeys: primary,
      processMetricKeys: Object.keys(metrics).filter((k) => !primary.includes(k)),
      withholdFlags: ['noValid'],
      metricGates: {},
      nextStep,
      popular: {
        conceptTitle: question,
        concept: construct,
        takeaway: nextStep,
        exampleTitle: '作答示例',
        example: '用独立的两块示教模型演练对齐正面和逐格登记高度。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '主试在带方向标记的三乘三底板上摆出模型。学生用相同方块在另一底板复制，完成后逐格记录层高。',
          },
          { title: '实际作答', text: '用独立的两块示教模型演练对齐正面和逐格登记高度。' },
          { title: '查看表现', text: nextStep },
        ],
        boundary: disclaimer,
        metricHelp: Object.fromEntries(
          primary.map((k) => [k, { label: metrics[k].label, explanation: metrics[k].explanation }]),
        ),
      },
      professional: {
        construct,
        procedure:
          '使用边长约 25 mm 的同色方块和两块相同 3×3 底板。主试按指定层高摆好模型，全程保持可见、两板朝向相同。记录学生模型的全部九格。',
        interpretation: nextStep,
        confounders: [disclaimer, '请结合未能观察的项目及中断记录解读。'],
        metricNotes: Object.fromEntries(
          rows.map(([k, , , definition]) => [k, { definition, readingHint: nextStep }]),
        ),
        configFields: [
          { key: 'totalTrials', label: '正式材料数' },
          { key: 'stimulusSetVersion', label: '材料版本' },
        ],
      },
    },
  },
]
