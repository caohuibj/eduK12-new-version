export const levels = [1, 2, 3, 4] as const
export const binKeys = levels.flatMap(level => ['confidence' + level + 'Count', 'confidence' + level + 'Correct', 'confidence' + level + 'Accuracy'])
export const metricInfo = {
  pairedCount: { label: '完整配对数', explanation: '既作出左右判断又报告信心、且未被中断的正式题数。', valueUnit: 'count' },
  judgedCount: { label: '已判断题数', explanation: '曝光时间合规且已选位置的正式题数，含判断后中断或跳过信心的题。', valueUnit: 'count' },
  judgmentAccuracy: { label: '左右判断正确率', explanation: '选对条纹位置的题数除以已判断题数。', valueUnit: 'ratio' },
  ...Object.fromEntries(levels.flatMap(level => [
    ['confidence' + level + 'Count', { label: level + '档配对数', explanation: '在完整配对中选择第' + level + '档信心的题数。', valueUnit: 'count' }],
    ['confidence' + level + 'Correct', { label: level + '档选对数', explanation: '第' + level + '档完整配对中，选对条纹位置的题数。', valueUnit: 'count' }],
    ['confidence' + level + 'Accuracy', { label: level + '档判断正确率', explanation: '第' + level + '档中选对侧别的题数除以该档配对数。该档没有回答时，正确率无可用记录。', valueUnit: 'ratio' }],
  ])),
} as Record<string, { label: string; explanation: string; valueUnit: 'count' | 'ratio' }>
