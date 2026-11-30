import { conditions, labels } from './protocol'
export const rateKeys = conditions.map((c) => c + 'Accuracy')
export const countKeys = conditions.flatMap((c) => [c + 'Correct', c + 'Count'])
export const metricInfo: Record<
  string,
  { label: string; explanation: string; valueUnit: 'count' | 'ratio' }
> = {
  validCount: {
    label: '有效作答数',
    explanation: '正式题中完整听完并选择了一项的题数。',
    valueUnit: 'count',
  },
  replayCount: { label: '完整重听题数', explanation: '完整播放过两遍的正式题数。', valueUnit: 'count' },
  ...Object.fromEntries(
    conditions.flatMap((c) => [
      [
        c + 'Accuracy',
        {
          label: labels[c] + '辨别正确率',
          explanation: '在有效' + labels[c] + '题中，选对异项的比例。没有有效题时留空。',
          valueUnit: 'ratio',
        },
      ],
      [
        c + 'Count',
        {
          label: labels[c] + '有效题数',
          explanation: '完整听完且作答的' + labels[c] + '题数。',
          valueUnit: 'count',
        },
      ],
      [
        c + 'Correct',
        { label: labels[c] + '选对数', explanation: '该条件中选对不同项的题数。', valueUnit: 'count' },
      ],
    ]),
  ),
}
