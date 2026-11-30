import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, valueUnit, explanation]) => [k, { label, valueUnit, explanation }]),
)
const title = '动态微世界问题解决',
  question = '能发现规律，并用它达到目标吗？',
  construct = '分别观察对有状态、带延迟耦合的双变量系统的关系识别与目标控制。',
  disclaimer =
    '供理解规则的初高中学生试测，阅读理解、工作记忆和探索习惯会影响表现。较少系统不足以评定一般问题解决能力。',
  nextStep = '分别读关系判断、目标达成和终点距离。'
function profile(profileLabel: string, n: number) {
  return {
    tier: 'PILOT' as const,
    profileLabel,
    showProductIndex: false,
    participantConclusion: construct,
    reportCaveats: ['本档共' + n + '个区组。', disclaimer],
  }
}
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'dynamicworld',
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
        '先用两个旋钮探索水池。有些影响隔一刻才出现。记录你发现的关系，然后从相同起点用有限次数达到目标。',
      summary: {
        template: '本次有效区组 {validBlocks} 个，终点距目标的平均格数 {meanDistance}，有效系统数 {systems}。',
        metricKeys: ['validBlocks', 'meanDistance', 'systems'],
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
        example: '探索时可只动一个旋钮，也可让旋钮都不动，看水位自己怎样变化。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '先用两个旋钮探索水池。有些影响隔一刻才出现。记录你发现的关系，然后从相同起点用有限次数达到目标。',
          },
          { title: '实际作答', text: '探索时可只动一个旋钮，也可让旋钮都不动，看水位自己怎样变化。' },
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
          '每个新系统从两池3格开始，6次探索后独立判断两个直接作用和一条延迟关系，重置后至多4次控制。冻结种子改变旋钮方向与受作用的水池。',
        interpretation: nextStep,
        confounders: [disclaimer, '切窗或定时呈现异常排除整个区组。'],
        metricNotes: Object.fromEntries(
          rows.map(([k, , , definition]) => [k, { definition, readingHint: nextStep }]),
        ),
        configFields: [
          { key: 'totalTrials', label: '正式区组数' },
          { key: 'stimulusSetVersion', label: '材料版本' },
        ],
      },
    },
  },
]
