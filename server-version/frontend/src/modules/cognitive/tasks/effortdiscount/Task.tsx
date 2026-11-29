import React from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { BlockTask } from '../shared/BlockTask'
import { activity, material } from './protocol'
export function Task(p: CognitiveTaskProps) {
  return (
    <BlockTask
      {...p}
      kind="effortdiscount"
      title="努力折扣选择"
      instruction="先体验两类工作：只判断奇偶，或在奇偶和大小之间交替。每轮自己选一类，再实际完成四题。"
      example="固定规则答对至少三题得2分；交替规则每轮标出积分，也需答对至少三题。"
      activity={activity}
      material={material}
      practiceFeedback={(rows) =>
        '刚选的工作实际答对 ' +
        rows[0].hits +
        ' / ' +
        rows[0].attempts +
        ' 题。正式阶段请同时考虑积分和自己愿意做的工作。'
      }
    />
  )
}
