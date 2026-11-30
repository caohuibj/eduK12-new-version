import React from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { BlockTask } from '../shared/BlockTask'
import { activity, material } from './protocol'
export function Task(p: CognitiveTaskProps) {
  return (
    <BlockTask
      {...p}
      kind="revealedpreference"
      title="奖励组合的显示偏好选择"
      instruction="用每轮给定的积分挑选星和叶的组合。两者的价格会变化，可选任一买得起的组合。"
      example="一颗星2分、一片叶1分，3分可以买一星一叶。各轮积分独立，组合按个人喜好选择。"
      activity={activity}
      material={material}
      practiceFeedback={(rows) =>
        '你完成了 ' + rows.length + ' 轮预算选择。价格会变，请每轮重新挑选自己想要的组合。'
      }
    />
  )
}
