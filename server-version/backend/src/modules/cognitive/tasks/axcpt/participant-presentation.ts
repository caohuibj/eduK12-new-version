import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { rows, primary } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, valueUnit, explanation]) => [k, { label, valueUnit, explanation }]),
)
const disclaimer =
    '阅读字母的熟悉度、反应速度、练习和罕见条件样本影响比例。不能根据一次表现断定个人控制策略、诊断或人群排序。',
  nextStep = '把目标命中与三种非目标误选、各类实际作答数一起阅读。'
const profile = (profileLabel: string, n: number) => ({
  tier: 'PILOT' as const,
  profileLabel,
  showProductIndex: false,
  participantConclusion: '观察能否保持先前的字母规则，在常见组合与少见组合中正确作答。',
  reportCaveats: ['本档共' + n + '题。', disclaimer],
})
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'axcpt',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title: '情境线索持续操作 AX-CPT',
    metrics,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    disclaimer,
    practicalTips: [nextStep],
    suppressTips: false,
    protocols: { experience: profile('体验版', 40), standard: profile('标准版', 80), research: profile('研究版', 120) },
    reportReading: {
      version: '3.0.0',
      title: '前面的线索怎样改变后面的选择？',
      introduction: '先记住第一个字母。第二个字母出现时，只有 A 之后紧接 X 才选「目标组合」。其余都选「其他组合」。',
      summary: {
        template:
          '本次有 {answeredCount} 次合格作答，其中把 {bxFalseAlarms} 个非 A 后的 X 选成目标，漏答 {omissionCount} 次。',
        metricKeys: ['answeredCount', 'bxFalseAlarms', 'omissionCount'],
      },
      studentMetricKeys: primary,
      processMetricKeys: Object.keys(metrics).filter((k) => !primary.includes(k)),
      withholdFlags: ['noUsableResponses'],
      metricGates: {},
      nextStep,
      chart: { kind: 'metrics', metricKeys: ['bxFalseAlarmRate', 'axHitRate', 'ayErrorRate', 'byErrorRate'] },
      popular: {
        conceptTitle: '前面的线索怎样改变后面的选择？',
        concept: '在常见AX目标引起期待的条件下，保持先前线索并用它判断随后字母。',
        takeaway: nextStep,
        exampleTitle: '同一个X可以有两种答案',
        example: '看到X时要回想上一个字母；如果刚才看到D，这一次仍选其他组合。',
        scene: 'rules',
        frames: [
          { title: '保持线索', text: '记住第一个字母。' },
          { title: '等第二个字母', text: '短暂间隔后看到一个新字母。' },
          { title: '用规则判断', text: '只有A接X属于目标。' },
        ],
        boundary: disclaimer,
        metricHelp: Object.fromEntries(
          primary.map((k) => [k, { label: metrics[k].label, explanation: metrics[k].explanation }]),
        ),
      },
      professional: {
        construct: '在常见AX目标引起期待的条件下，保持先前线索并用它判断随后字母。',
        procedure:
          '每20题含14次AX、2次AY、2次BX和2次BY。B代表非A线索，Y代表非X探测字母。线索显示450毫秒，十字间隔850毫秒，探测字母最多1700毫秒，每一题均要求二选一。',
        interpretation:
          '按合格实际作答分别计算AX选目标的比例、BX/AY/BY误选目标的比例。每类至少三次实际作答才报告比例。漏答、提前键和中断分别列出。BX和AY不能单独证明个人采用某种控制策略。',
        confounders: [
          '阅读字母的熟悉度、反应速度、练习和罕见条件样本影响比例。不能根据一次表现断定个人控制策略、诊断或人群排序。',
          '适用于能区分大写拉丁字母并通过所有四种练习组合的学龄学生。幼儿常用的图像版与本字母任务不同。',
        ],
        metricNotes: Object.fromEntries(rows.map(([k, , , definition]) => [k, { definition, readingHint: nextStep }])),
        configFields: [
          { key: 'totalTrials', label: '正式试次数' },
          { key: 'stimulusSetVersion', label: '刺激协议版本' },
        ],
      },
    },
  },
]
