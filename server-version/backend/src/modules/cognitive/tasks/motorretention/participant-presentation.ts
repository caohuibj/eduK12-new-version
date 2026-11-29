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
const title = '动作序列技能学习与延迟保持',
  question = '练习结束和隔日复测时，能正确完成多少个序列？',
  construct = '在固定时段记录动作序列习得，并以实际跨访次间隔比较保持及迁移。',
  disclaimer =
    '仅支持同一登录学生的独立分配与原浏览器续做。睡眠、手部状态及间隔中的额外练习会影响解释。单访次不输出保持差值。',
  nextStep = '先看各访次完整序列数和错误率，再在足够间隔下比较练过和未练序列。'
function profile(profileLabel: string, n: number) {
  return {
    tier: 'PILOT' as const,
    profileLabel,
    showProductIndex: false,
    participantConclusion: construct,
    reportCaveats: ['本档共' + n + '个访次。', disclaimer],
  }
}
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'motorretention',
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
      experience: profile('体验版', 2),
      standard: profile('标准版', 2),
      research: profile('科研版', 2),
    },
    reportReading: {
      version: '3.0.0',
      title: question,
      introduction:
        '登录同一学生账号。第一天练习固定五键序列，20 至 36 小时后用同一浏览器和键盘完成练过及未练序列。',
      summary: {
        template: '本次共有 {validBlocks} 个可解释访次，另有 {excludedBlocks} 个缺失或排除访次。',
        metricKeys: ['validBlocks', 'excludedBlocks'],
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
        example: '示范为 1 2 3 2 1 时，从头到尾连续按五键，再从头重复。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '登录同一学生账号。第一天练习固定五键序列，20 至 36 小时后用同一浏览器和键盘完成练过及未练序列。',
          },
          { title: '实际作答', text: '示范为 1 2 3 2 1 时，从头到尾连续按五键，再从头重复。' },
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
          '每段 20 秒，体验、标准、科研每访分别四、六、八段。服务端将训练摘要、复测开始与结束绑定同一学生会话。每五键构成一次尝试，末尾不满五键不算完整序列。',
        interpretation: nextStep,
        confounders: [disclaimer, '只有完整训练和合格时间窗口内的完整复测才计算保持和迁移。'],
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
