import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { measures, main, detail, disclaimer } from './definitions'
const metrics = Object.fromEntries(
  measures.map((m) => [m.key, { label: m.label, explanation: m.explanation }]),
)
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'mot',
    engineVersion: '2.0.0',
    scoringVersion: '2.0.0',
    presentationVersion: '3.0.0',
    title: '多目标追踪',
    experienceHeadline: 'trackedRate',
    metrics,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    suppressTips: false,
    practicalTips: ['依次看每种目标数量的有效轮数和选对比例。'],
    disclaimer,
    protocols: {
      experience: {
        tier: 'PILOT',
        profileLabel: '体验版',
        participantConclusion:
          '记住刚才加圈的小球，标记消失后继续跟着它们。小球被遮住再出现时，选出原来的目标。',
        reportCaveats: [
          '追踪数受校准、屏幕刷新、观看距离及选择方式影响。没有分龄常模，不据此推断最大追踪容量。',
        ],
        showProductIndex: false,
      },
      standard: {
        tier: 'PILOT',
        profileLabel: '标准版',
        participantConclusion:
          '记住刚才加圈的小球，标记消失后继续跟着它们。小球被遮住再出现时，选出原来的目标。',
        reportCaveats: [
          '追踪数受校准、屏幕刷新、观看距离及选择方式影响。没有分龄常模，不据此推断最大追踪容量。',
        ],
        showProductIndex: false,
      },
      research: {
        tier: 'PILOT',
        profileLabel: '研究版',
        participantConclusion:
          '记住刚才加圈的小球，标记消失后继续跟着它们。小球被遮住再出现时，选出原来的目标。',
        reportCaveats: [
          '追踪数受校准、屏幕刷新、观看距离及选择方式影响。没有分龄常模，不据此推断最大追踪容量。',
        ],
        showProductIndex: false,
      },
    },
    reportReading: {
      version: '3.0.0',
      title: '多目标追踪',
      introduction: '记住刚才加圈的小球，标记消失后继续跟着它们。小球被遮住再出现时，选出原来的目标。',
      summary: {
        template: '本次 {validTrials} 轮可用，共追踪 {targetCount} 个目标，选中 {trackedCount} 个。',
        metricKeys: ['validTrials', 'targetCount', 'trackedCount'],
      },
      studentMetricKeys: main,
      processMetricKeys: detail,
      withholdFlags: ['noUsable'],
      metricGates: {},
      nextStep: '依次看每种目标数量的有效轮数和选对比例。',
      illustration: 'sequence',
      popular: {
        conceptTitle: '多目标追踪',
        concept: '当多个相同的小球一起运动时，记住原来标出的几个，需要同时关注不同位置。',
        takeaway: '依次看每种目标数量的有效轮数和选对比例。',
        exampleTitle: '一次作答',
        example: '开始时有两个球带圈。圈消失后保持追踪，最后选出刚才的两个球。',
        scene: 'sequence',
        frames: [
          { title: '观察', text: '记住带圈目标' },
          { title: '追踪变化', text: '标记消失，继续追踪' },
          { title: '作答', text: '遮盖后选出原目标' },
        ],
        boundary: disclaimer,
        metricHelp: metrics,
      },
      professional: {
        construct:
          '学生在移动干扰物中同时跟踪多个已标记目标，通过相同运动速度的2、3、5目标条件估计分配注意表现。',
        procedure:
          '自测观看距离与5厘米标尺。10个同形圆在12°视野内以4°/秒运动8秒。提示1秒、遮盖0.5秒、末位选择，按2、3、5目标分层。',
        interpretation:
          '按目标数分层阅读。全场比例以有效目标数量加权，不能把选对的绝对数直接当作容量或跨负荷比较。中断之前完整且通过画面检查的轮次保留。提示、运动或遮盖阶段超时、运动画面停顿或帧数不足的轮次单独计数。',
        confounders: [disclaimer],
        metricNotes: Object.fromEntries(
          measures.map((m) => [
            m.key,
            { definition: m.explanation, readingHint: '依次看每种目标数量的有效轮数和选对比例。' },
          ]),
        ),
        configFields: [{ key: 'totalTrials', label: '正式轮数' }],
      },
    },
  },
]
