import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { metricInfo } from './definitions'
const tip = '把已见图与未见图的选对数放在相同的有效对数上比较，报告给出本次相差的百分点。',
  limitation =
    '阅读名称、物品熟悉度、刻意回忆、答题策略及偶然猜测均可能影响差值。小题量的一次测量不能代表稳定能力。',
  goal = '先看一组完整物品，再从不完整线索辨认名称。比较同一批次里看过或未看过的图。'
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'repetitionpriming',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title: '知觉重复启动',
    metrics: metricInfo,
    experienceHeadline: 'pairedCount',
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    practicalTips: [tip],
    disclaimer: limitation,
    suppressTips: false,
    protocols: {
      experience: {
        tier: 'PILOT',
        profileLabel: '简短体验',
        participantConclusion: '先看一组完整物品，再从不完整线索辨认名称。比较同一批次里看过或未看过的图。',
        reportCaveats: ['完整图4张、碎片图8张，按完整材料对解读。'],
        showProductIndex: false,
      },
      standard: {
        tier: 'PILOT',
        profileLabel: '标准测验',
        participantConclusion: '先看一组完整物品，再从不完整线索辨认名称。比较同一批次里看过或未看过的图。',
        reportCaveats: ['完整图8张、碎片图16张，按完整材料对解读。'],
        showProductIndex: false,
      },
      research: {
        tier: 'PILOT',
        profileLabel: '科研长程测验',
        participantConclusion: '先看一组完整物品，再从不完整线索辨认名称。比较同一批次里看过或未看过的图。',
        reportCaveats: ['完整图12张、碎片图24张，按完整材料对解读。'],
        showProductIndex: false,
      },
    },
    reportReading: {
      version: '3.0.0',
      title: '知觉重复启动',
      introduction: goal,
      summary: {
        template:
          '本次可以比较 {pairedCount} 对物品。看过的图选对 {seenCorrect} 张，没看过的图选对 {unseenCorrect} 张。',
        metricKeys: ['pairedCount', 'seenCorrect', 'unseenCorrect'],
      },
      studentMetricKeys: [
        'pairedCount',
        'seenAccuracy',
        'unseenAccuracy',
        'primingDifference',
        'seenCorrect',
        'unseenCorrect',
      ],
      processMetricKeys: ['exposureCount', 'seenUsable', 'unseenUsable'],
      withholdFlags: ['noPairs'],
      metricGates: {},
      nextStep: tip,
      chart: { kind: 'metrics', metricKeys: ['seenAccuracy', 'unseenAccuracy'] },
      illustration: 'sequence',
      popular: {
        conceptTitle: '先看过的物品更容易认出吗？',
        concept: goal,
        takeaway: tip,
        exampleTitle: '怎么看差值',
        example: '如果两组各有4张，先看过的认对3张，未看过的认对2张，本次相差25个百分点。',
        scene: 'sequence',
        frames: [
          { title: '先观察', text: '看完整图，判断平时会怎样使用这个物品。' },
          { title: '再辨认', text: '从断开的线索中辨认物品，选出它的名称。' },
          { title: '比较', text: '把先前看过与未看过的图放在一起比较。' },
        ],
        boundary: limitation,
        metricHelp: metricInfo,
      },
      professional: {
        construct: '同图暴露后的碎片辨认重复启动',
        procedure:
          '完整黑白线图呈现1500毫秒后遮去，学生判断使用该物时自己通常是否用双手。穿插两道点数比较，再以固定断线程度从四个名称辨认。A/B表将同组匹配图的已见与未见身份互换。没有辨认出来计为该条件的一次未选对，技术中断和跳过记缺失。',
        interpretation: limitation,
        confounders: ['名称熟悉度与阅读', '材料难度与天花板效应', '主动记忆策略', '暴露至识别的自定进度间隔'],
        metricNotes: Object.fromEntries(
          Object.entries(metricInfo).map(([k, m]) => [k, { definition: m.explanation, readingHint: tip }]),
        ),
        configFields: [{ key: 'totalTrials', label: '整图暴露与碎片辨认记录总数' }],
      },
    },
  },
]
