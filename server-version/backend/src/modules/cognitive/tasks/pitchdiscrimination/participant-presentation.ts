import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { displayMetrics as metrics, primary } from './definitions'
const disclaimer = '这是固定频差下的正确率。没有自适应测阈、声压校准或儿童听力常模。'
const nextStep = '先看每档实际听清、作答和答对了几题，再看小差别与大差别时的正确率。'
function protocol(n: number, profileLabel: string) {
  return {
    tier: 'PILOT' as const,
    profileLabel,
    showProductIndex: false,
    participantConclusion: '把三种频差分别放在对应实际题数下阅读。',
    reportCaveats: ['每种条件计划' + n + '题，报告附实际题数。', disclaimer],
  }
}
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'pitchdiscrimination',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title: '纯音频率辨别',
    metrics,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    disclaimer,
    practicalTips: [nextStep],
    suppressTips: false,
    protocols: { experience: protocol(4, '体验版'), standard: protocol(8, '正式版'), research: protocol(12, '研究版') },
    reportReading: {
      version: '3.0.0',
      title: '不同高低差，听起来有多明显',
      introduction: '听两个短音，判断哪一个更高。',
      summary: {
        template:
          '正式共 {scheduledTrials} 题，选择了哪声更高的有 {answeredTrials} 题。另有 {unsureTrials} 题听到了但分不清。',
        metricKeys: ['scheduledTrials', 'answeredTrials', 'unsureTrials'],
      },
      studentMetricKeys: primary,
      processMetricKeys: Object.keys(metrics).filter((k) => !primary.includes(k)),
      withholdFlags: ['noUsableAnswers'],
      metricGates: {},
      nextStep,
      chart: { kind: 'metrics', metricKeys: primary },
      popular: {
        conceptTitle: '哪一声的音调更高？',
        concept: '每题听两个短音，选第一声还是第二声的音调更高。两声之间有一小段安静，响一些不等于音调更高。',
        takeaway: nextStep,
        exampleTitle: '试着听两声',
        example: '先听到较低的音，稍等又听到较高的音，这时选「第二声更高」。声音高低和声音大小是两回事。',
        scene: 'sequence',
        frames: [
          {
            title: '听第一声',
            text: '先听音调，把它作为第一声的参照。',
          },
          {
            title: '听第二声',
            text: '等待短暂安静后，再听下一声。',
          },
          {
            title: '选高的那声',
            text: '按先后顺序选哪一声更高。',
          },
        ],
        boundary: disclaimer,
        metricHelp: Object.fromEntries(
          primary.map((k) => [k, { label: metrics[k].label, explanation: metrics[k].explanation! }]),
        ),
      },
      professional: {
        construct: '比较两段短纯音的音高，按2%、5%、12%三种频率差分别计分。',
        procedure:
          '每12题覆盖3档频差、两种基频区域和高音出现的两个位置。每个正弦纯音350毫秒，两音间静音350毫秒，两端各15毫秒渐变。标准档每一档8题。',
        interpretation:
          '答对数除以相应频差实际听清的题数。听到了但分不清保留在分母，整个条件无人为选择时不估计。每档作答不足该档计划数的一半时显示样本少。',
        confounders: [
          '耳机佩戴、背景声、个人可听性及注意力都会影响选择。',
          '浏览器音频时钟调度不等于对设备实际声压与扬声器输出的校准。',
          '这是固定频差下的正确率。没有自适应测阈、声压校准或儿童听力常模。',
        ],
        metricNotes: Object.fromEntries(
          Object.entries(metrics).map(([k, m]) => [k, { definition: m.explanation!, readingHint: nextStep }]),
        ),
        configFields: [
          { key: 'totalTrials', label: '正式题数' },
          { key: 'stimulusSetVersion', label: '纯音刺激版本' },
        ],
      },
    },
  },
]
