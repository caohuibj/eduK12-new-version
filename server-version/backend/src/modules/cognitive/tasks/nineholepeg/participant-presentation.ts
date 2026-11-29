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
const title = '九孔插板手部灵巧测验'
const question = '左右手完成同一插取任务各需多久？'
const construct = '在九孔插板上单手逐根插满九孔，再逐根取回容器。左右手分别计时。'
const disclaimer = '不同板型、计时起止及手部活动限制影响可比性。时间仅代表本设备与该完整回合。'
const nextStep = '分别查看左右手完整回合的秒数、掉落数和优势手。'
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
    testType: 'nineholepeg',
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
      standard: profile('标准版', 1),
      research: profile('科研版', 1),
    },
    reportReading: {
      version: '3.0.0',
      title: question,
      introduction: '在九孔插板上单手逐根插满九孔，再逐根取回容器。左右手分别计时。',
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
        example: '用示教孔练习插入并取回少量插柱。正式由主试记录首次触碰插柱至最后一根回到容器的秒数。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '在九孔插板上单手逐根插满九孔，再逐根取回容器。左右手分别计时。',
          },
          {
            title: '实际作答',
            text: '用示教孔练习插入并取回少量插柱。正式由主试记录首次触碰插柱至最后一根回到容器的秒数。',
          },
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
          '使用同一型号的标准九孔插板、原配九根插柱、收纳盘和秒表。记录型号及器材版本，按厂家规范定位；每次单手连续完成插入和取回，记录掉落。',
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
