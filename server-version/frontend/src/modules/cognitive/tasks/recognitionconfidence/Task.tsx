import React from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { BlockTask } from '../shared/BlockTask'
import { activity, material } from './protocol'
export function Task(p: CognitiveTaskProps) {
  return (
    <BlockTask
      {...p}
      kind="recognitionconfidence"
      title="再认判断的信心辨别"
      instruction="先记住一组词。之后每个词先判断本组是否见过，再独立报告对刚才判断的信心。"
      example="熟悉一个词也可能是这一组第一次见。信心可以低，也可以高。"
      activity={activity}
      material={material}
      practiceFeedback={(rows) =>
        '练习中 ' +
        rows.length +
        ' 次再认，答对 ' +
        rows.filter((x) => x.correct).length +
        ' 次。信心请按当时把握选择，各档都可以使用。'
      }
    />
  )
}
