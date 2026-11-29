import React, { useMemo } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { TonePairTask } from '../shared/TonePairTask'
import { pitchPlan, pitchPractice } from './protocol'

export function PitchDiscriminationTask(props: CognitiveTaskProps) {
  const { randomSeed, config } = props.taskContext
  const formal = useMemo(() => pitchPlan(randomSeed, Number(config.totalTrials)), [randomSeed, config.totalTrials])
  return (
    <TonePairTask
      {...props}
      title="纯音频率辨别"
      rule="每题听两个短音，选第一声还是第二声的音调更高。两声之间有一小段安静，响一些不等于音调更高。"
      example={<p>先听到较低的音，稍等又听到较高的音，这时选「第二声更高」。声音高低和声音大小是两回事。</p>}
      hint="适合能听清两声、能在示例中理解高低与先后的学龄学生。正式每12题可以休息。"
      prompt="哪一声的音调更高？"
      labels={['第一声更高', '第二声更高']}
      formal={formal}
      practice={(round) => pitchPractice(randomSeed, round)}
      blockSize={12}
      correct={(q) => (q.firstHz > q.secondHz ? 0 : 1)}
      explain={(q) => (q.firstHz > q.secondHz ? '第一声' : '第二声') + '的音调更高。可以用前后两声的高低来判断。'}
    />
  )
}
