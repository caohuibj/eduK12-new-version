import React, { useMemo } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { TonePairTask } from '../shared/TonePairTask'
import { delayPlan, delayPractice } from './protocol'

export function ToneDelayMatchTask(props: CognitiveTaskProps) {
  const { randomSeed, config } = props.taskContext
  const formal = useMemo(() => delayPlan(randomSeed, Number(config.totalTrials)), [randomSeed, config.totalTrials])
  return (
    <TonePairTask
      {...props}
      title="非言语声音延迟匹配"
      rule="听第一声，静静记住它的音高。空一会儿再听第二声，选音调相同还是不同。空白时间有时短，有时会到4秒，等第二声结束再作答。"
      example={<p>先听一声，再安静等待。如果第二声更高或更低，就选「音高不同」。如果两声音调一样，选「音高相同」。</p>}
      hint="适合能辨认同音和异音、理解安静等待的学龄学生。先做短间隔题，每8题可以休息。"
      prompt="第二声和第一声的音高相同吗？"
      labels={['音高相同', '音高不同']}
      formal={formal}
      practice={(round) => delayPractice(randomSeed, round)}
      blockSize={8}
      correct={(q) => (q.firstHz === q.secondHz ? 0 : 1)}
      explain={(q) =>
        q.firstHz === q.secondHz
          ? '前后两声的音调一样，选择音高相同。'
          : '两声音调不同。第二声比第一声' + (q.secondHz > q.firstHz ? '高' : '低') + '。'
      }
    />
  )
}
