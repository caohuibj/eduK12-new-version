import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, unit, explanation]) => [
    k,
    {
      label,
      ...(unit === 'score' ? { displayUnit: k === 'intervalHours' ? '小时' : '组' } : { valueUnit: unit }),
      explanation,
    },
  ]),
)
const title = '节拍同步与继续敲击',
  question = '跟拍和无声继续时，按键节律如何变化？',
  construct = '在外部节拍和无声延续两种条件下记录按键时序。',
  disclaimer = '音频系统与键盘延迟会影响同步误差。当前仅有软件时钟证据，尚待目标设备实测与儿童试做。',
  nextStep = '先看配对数及排除数，再解释软件估计偏差和延续变异。'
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
    testType: 'rhythmtapping',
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
      introduction: '用空格跟随八个节拍，声音停止后以相同速度继续八拍。',
      summary: {
        template: '有声段有 {pacedHits} 次配对，无声段取得 {intervalCount} 个连续间隔。',
        metricKeys: ['pacedHits', 'intervalCount'],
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
        example: '节拍每半秒响一次，声音撤去后仍按刚才的速度敲击。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '用空格跟随八个节拍，声音停止后以相同速度继续八拍。',
          },
          { title: '实际作答', text: '节拍每半秒响一次，声音撤去后仍按刚才的速度敲击。' },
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
          '冻结间隔为 450、500 或 550 毫秒。有声段舍去最初两拍，按最近的节拍槽配对，超窗和重复按键单列。静音段仅计算连续槽间隔。',
        interpretation: nextStep,
        confounders: [disclaimer, '声音暂停、中断或调度异常的整组排除。'],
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
