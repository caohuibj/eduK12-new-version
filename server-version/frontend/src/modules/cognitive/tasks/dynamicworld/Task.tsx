import React from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { BlockTask } from '../shared/BlockTask'
import { activity, material } from './protocol'
export function Task(p: CognitiveTaskProps) {
  return (
    <BlockTask
      {...p}
      kind="dynamicworld"
      title="动态微世界问题解决"
      instruction="先用两个旋钮探索水池。有些影响隔一刻才出现。记录你发现的关系，然后从相同起点用有限次数达到目标。"
      example="探索时可只动一个旋钮，也可让旋钮都不动，看水位自己怎样变化。"
      activity={activity}
      material={material}
      practiceFeedback={(r) =>
        '练习识别出 ' +
        r.identified +
        ' / 3 条关系，最后离目标相差 ' +
        r.distance +
        ' 格。正式系统的旋钮关系可以改变。'
      }
    />
  )
}
