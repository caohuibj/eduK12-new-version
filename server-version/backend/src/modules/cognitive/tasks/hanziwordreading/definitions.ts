import { metric } from '../../task-primitives'
export const measures = {
  acceptedRate: {
    label: '按规则读出的比例',
    explanation: '首次读对和自行改对的卡数，除以主试可以判定的卡数；明确未答留在分母，未能可靠判定另列。',
  },
  acceptedCount: { label: '按规则读出的张数', explanation: '首次正确加上自我纠正后正确的张数。' },
  firstCorrectCount: { label: '首次读对的张数', explanation: '第一次完整朗读就符合此卡接受的读音。' },
  selfCorrectedCount: {
    label: '自行改对的张数',
    explanation: '没有经主试提示，在收回字卡之前自行改为可接受读音。',
  },
  errorCount: { label: '出现明确错读的张数', explanation: '可听清，并与事先列出的读法有明确差异。' },
  noResponseCount: {
    label: '明确未答的张数',
    explanation: '学生表示不会或放弃，主试已经给足按本次规则完成朗读的机会。',
  },
  uncertainCount: {
    label: '无法可靠判定的张数',
    explanation: '噪音、听不清、语言变体难以判断或意外提示，均记为无法判定。',
  },
  countableCount: { label: '可判定的张数', explanation: '本次全部呈现的字卡减去无法可靠判定的卡数。' },
  characterCorrect: { label: '单字读对张数', explanation: '单字卡首次读对或自行改对的张数。' },
  characterDenominator: { label: '单字可判定张数', explanation: '全部单字卡减去无法判定的单字。' },
  wordCorrect: { label: '词语读对张数', explanation: '词语卡全部音节读对或自行改对的张数。' },
  wordDenominator: { label: '词语可判定张数', explanation: '全部词语卡减去无法判定的词语。' },
}
export const metrics = Object.fromEntries(
  Object.entries(measures).map(([key, m]) => [
    key,
    metric(
      key,
      m.label,
      '汉字字词口头认读',
      key === 'acceptedRate' ? 'ratio' : 'count',
      key === 'acceptedRate' ? 'higher_is_better' : 'descriptive',
      key === 'acceptedRate' ? 'primary' : 'secondary',
      { description: m.explanation },
    ),
  ]),
)
export const detailKeys = [
  'acceptedCount',
  'selfCorrectedCount',
  'errorCount',
  'noResponseCount',
  'uncertainCount',
  'characterCorrect',
  'characterDenominator',
  'wordCorrect',
  'wordDenominator',
]
export const disclaimer =
  '报告描述本次普通话简体字词现场认读。主试判断、语言接触和所选字表均有影响。本项目尚无分年级常模、阅读年龄或诊断界值。'
