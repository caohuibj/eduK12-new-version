import React from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { BlockTask } from '../shared/BlockTask'
import { activity, material } from './protocol'
export function Task(p: CognitiveTaskProps) {
  return (
    <BlockTask
      {...p}
      kind="delayedjudgment"
      title="延迟学习判断"
      instruction="学习配对词。短暂等待后只看第一个词，预测稍后能否想起搭档，最后实际输入搭档。"
      example="例如学过「小船—月亮」，预测时只见「小船」。最后凭记忆输入「月亮」。"
      activity={activity}
      material={material}
      practiceFeedback={(rows) =>
        '刚才回忆正确 ' +
        rows.filter((x) => x.right).length +
        ' / ' +
        rows.length +
        '。正式阶段先预测，再只凭线索输入搭档。'
      }
    />
  )
}
