import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { measures, detailKeys, disclaimer } from './definitions'
const tip = '先核对使用的材料和可判定张数，再查看首次读对、自我纠正和明确未答的次数。'
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    presentationVersion: '3.0.0',
    testType: 'hanziwordreading',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    title: '汉字字词认读',
    experienceHeadline: 'acceptedRate',
    metrics: measures,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    practicalTips: [tip],
    suppressTips: false,
    disclaimer,
    protocols: Object.fromEntries(
      ['experience', 'standard', 'research'].map((p) => [
        p,
        {
          tier: 'PILOT',
          profileLabel: p === 'experience' ? '体验版' : p === 'standard' ? '标准版' : '研究版',
          participantConclusion: '现场教师记录的本次独立朗读。',
          reportCaveats: ['口音不确定、环境干扰、熟悉字表都可能影响判断。'],
          showProductIndex: false,
        },
      ]),
    ),
    reportReading: {
      version: '3.0.0',
      title: '这次有哪些字词独立读出来了？',
      introduction: '学生逐张朗读，教师按本次字表事先列出的读音记录。报告分开显示首次读对、自行改对、错读和未答。',
      summary: {
        template:
          '本次有 {countableCount} 张字卡可判定，其中 {acceptedCount} 张独立读对或自行改对，相符比例为 {acceptedRate}。',
        metricKeys: ['countableCount', 'acceptedCount', 'acceptedRate'],
      },
      studentMetricKeys: ['acceptedRate', 'countableCount', 'firstCorrectCount'],
      processMetricKeys: detailKeys,
      withholdFlags: ['noOralResponses'],
      metricGates: {},
      nextStep: tip,
      illustration: 'sequence',
      popular: {
        conceptTitle: '看字词，读出声',
        concept: '字音需要从看到的字形中提取。词语里的另一个字有时也会帮助判断。',
        takeaway: '独立改正读音也单独记录，可以和最初就读出的情况一起看。',
        exampleTitle: '一张字卡怎样记录',
        example: '看到一个熟悉的词后，如果学生自己发现刚才读错并改对，老师会记为「自行改对」。',
        scene: 'sequence',
        frames: [
          { title: '看', text: '学生只看字词。' },
          { title: '读', text: '独立说出读音。' },
          { title: '记录', text: '老师收回屏幕再编码。' },
        ],
        boundary: '这些字卡只是本次选取的材料。单次表现不能推算会认多少汉字。',
        metricHelp: measures,
      },
      professional: {
        construct: '简体汉字与词语的口头认读',
        procedure:
          '按年级和A/B备用卷冻结材料。每轮学生只看字词，教师收回屏幕后核对冻结普通话读音。体验3个单字和3个词，标准及研究各6个单字和6个词。没有命名时限。',
        interpretation:
          '提前读错后独立纠正可算读对；未答保留在可判定分母并单列，未能可靠分辨的作答不计入。缺少可辨认的朗读时撤下解释。',
        confounders: [
          '主试不能提示、示范正式目标或替学生作答；听不清或读音变体不确定时须标记无法判定。',
          '普通话接触、自报的同卷接触经历、词汇熟悉度和主试听辨都可能影响表现，两卷未证明等值。',
        ],
        metricNotes: Object.fromEntries(
          Object.entries(measures).map(([k, m]) => [
            k,
            { definition: m.explanation, readingHint: '结合可判定张数、字表和现场条件判断。' },
          ]),
        ),
        configFields: [{ key: 'totalTrials', label: '正式字卡张数' }],
      },
    },
  },
]
