import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { displayMetrics as metrics, primary } from './definitions'
const disclaimer = '本次是单个音高的短时匹配。未测多项目容量，没有年龄常模或诊断界值。'
const nextStep = '先看短间隔能否辨清两声，再一起看两个延迟下的辨出变化与误报变化，以及每项实际有几题。'
function protocol(n: number, profileLabel: string) {
  return {
    tier: 'PILOT' as const,
    profileLabel,
    showProductIndex: false,
    participantConclusion: '先读短间隔辨听，再读延迟判断中辨出音高改变或误以为改变的次数。',
    reportCaveats: ['每种条件计划' + n + '题，报告附实际题数。', disclaimer],
  }
}
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'tonedelaymatch',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title: '非言语声音延迟匹配',
    metrics,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    disclaimer,
    practicalTips: [nextStep],
    suppressTips: false,
    protocols: {
      experience: protocol(8, '体验版'),
      standard: protocol(16, '正式版'),
      research: protocol(24, '研究版'),
    },
    reportReading: {
      version: '3.0.0',
      title: '等一会儿，还能认出原来的音调吗',
      introduction: '记住第一声，经过安静的间隔后判断第二声是否和它一样高。',
      summary: {
        template:
          '正式共 {scheduledTrials} 题，完成同异判断 {answeredTrials} 题。另有 {unsureTrials} 题听到了但分不清。',
        metricKeys: ['scheduledTrials', 'answeredTrials', 'unsureTrials'],
      },
      studentMetricKeys: primary,
      processMetricKeys: Object.keys(metrics).filter((k) => !primary.includes(k)),
      withholdFlags: ['noUsableAnswers'],
      metricGates: Object.fromEntries(
        primary.filter((k) => k !== 'baselineAccuracy').map((k) => [k, ['baselineLimited']]),
      ),
      nextStep,
      chart: { kind: 'metrics', metricKeys: primary },
      popular: {
        conceptTitle: '第二声和第一声的音高相同吗？',
        concept:
          '听第一声，静静记住它的音高。空一会儿再听第二声，选音调相同还是不同。空白时间有时短，有时会到4秒，等第二声结束再作答。',
        takeaway: nextStep,
        exampleTitle: '试着听两声',
        example: '先听一声，再安静等待。如果第二声更高或更低，就选「音高不同」。如果两声音调一样，选「音高相同」。',
        scene: 'sequence',
        frames: [
          {
            title: '记住第一声',
            text: '先把听到的音调记在心里。',
          },
          {
            title: '安静等待',
            text: '有时只等一瞬，有时安静几秒。',
          },
          {
            title: '比较音高',
            text: '第二声变高或变低都算不同。',
          },
        ],
        boundary: disclaimer,
        metricHelp: Object.fromEntries(
          primary.map((k) => [k, { label: metrics[k].label, explanation: metrics[k].explanation! }]),
        ),
      },
      professional: {
        construct: '先测短间隔同异辨听，再比较延迟1.5秒或4秒后的音高同异判断。每次只需保持一个音。',
        procedure:
          '每题两个300毫秒正弦纯音，两端各15毫秒渐变。先完成250毫秒间隔基线，再交错呈现静音1.5秒与4秒的题目。每种条件同音和异音等量；不同音相差3个半音。每类首音与第二音的高低分布平衡。',
        interpretation:
          '命中是异音报不同，虚报是同音报不同。按各自已判断题数作分母，分不清或没听清均排除。基线同、异样本各至少max(3,计划同类题数的一半向上取整)且基线正确率≥75%才给出延迟率；每个延迟率自己的分母也须达该数。未达标保留计数。此门槛仅用于本协议出数。',
        confounders: [
          '耳机佩戴、背景声、个人可听性及注意力都会影响选择。',
          '浏览器音频时钟调度不等于对设备实际声压与扬声器输出的校准。',
          '本次是单个音高的短时匹配。未测多项目容量，没有年龄常模或诊断界值。',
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
