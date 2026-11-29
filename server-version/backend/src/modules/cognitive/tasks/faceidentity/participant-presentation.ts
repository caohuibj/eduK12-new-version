import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, valueUnit, explanation]) => [k, { label, valueUnit, explanation }]),
)
const title = '跨视角陌生面孔匹配',
  question = '换一个角度，还能认出同一张脸吗？',
  construct = '在正面和侧转的陌生虚拟面孔间进行同时身份匹配。',
  disclaimer =
    '合成面孔采用相同的照明、表情、底色和造型条件；由几何参数确定同一性，真实人脸泛化及年龄适用性待检验。',
  nextStep = '分别看同人题认对数、异人误认数、各自的已答题数以及跳过数。'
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
    testType: 'faceidentity',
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
        '每次并排看两张虚拟面孔。一张为正面，另一张略微侧转。判断它们是否属于同一个人，也可以跳过。',
      summary: {
        template: '本次有效区组 {validBlocks} 个，同人题认对 {sameHits} 次，异人题误认 {falseMatches} 次。',
        metricKeys: ['validBlocks', 'sameHits', 'falseMatches'],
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
        example: '视角变化会改变轮廓。可同时比较鼻子、嘴和下颌，结合几处线索再作决定。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '每次并排看两张虚拟面孔。一张为正面，另一张略微侧转。判断它们是否属于同一个人，也可以跳过。',
          },
          { title: '实际作答', text: '视角变化会改变轮廓。可同时比较鼻子、嘴和下颌，结合几处线索再作决定。' },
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
          '每组八次同时匹配，平衡同人和异人、左转和右转以及正面图在屏幕的哪一边。一次会话内每个身份只进入一对正式材料。',
        interpretation: nextStep,
        confounders: [disclaimer, '刺激载入失败时无法开始；切窗或失焦影响该区组。'],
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
