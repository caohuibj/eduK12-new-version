import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, unit, explanation]) => [
    k,
    {
      label,
      ...(unit === 'score' ? { displayUnit: k === 'rigPointErrorPx' ? '像素' : '度' } : { valueUnit: unit }),
      explanation,
    },
  ]),
)
const title = '视觉反馈旋转适应',
  question = '视觉反馈改变及恢复时，指向方向怎样变化？',
  construct = '比较正常反馈、旋转反馈与撤除旋转时的方向误差。',
  disclaimer = '只适用遮挡手部的鼠标或数位笔装置。浏览器轨迹为归一化操作区坐标，尚待目标装置误差与重复性校准。',
  nextStep = '结合基线、早晚旋转误差和撤除后的反向偏移阅读。'
function profile(profileLabel: string, n: number) {
  return {
    tier: 'PILOT' as const,
    profileLabel,
    showProductIndex: false,
    participantConclusion: construct,
    reportCaveats: ['本档共' + n + '个正式区组。', disclaimer],
  }
}
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'rotationadapt',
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
      introduction: '遮挡手部，在中央按住鼠标或数位笔向圆环上的目标伸出。',
      summary: {
        template: '取得 {validBlocks} 个完整区组，共 {validMoves} 次有效指向。',
        metricKeys: ['validBlocks', 'validMoves'],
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
        example: '目标在右侧时，从中心向右移动，观察屏幕上反馈点的位置。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '遮挡手部，在中央按住鼠标或数位笔向圆环上的目标伸出。',
          },
          { title: '实际作答', text: '目标在右侧时，从中心向右移动，观察屏幕上反馈点的位置。' },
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
          '四次基线、十二次旋转、四次撤除，每个四次段均衡四个方向。反馈旋转为左或右 30 度，按扰动方向统一误差符号。',
        interpretation: nextStep,
        confounders: [disclaimer, '越界、设备变更、路径不完整或切窗的区组排除。'],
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
