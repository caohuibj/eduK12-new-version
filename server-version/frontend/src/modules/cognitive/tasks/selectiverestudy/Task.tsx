import React from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { BlockTask } from '../shared/BlockTask'
import { activity, material } from './protocol'
export function Task(p: CognitiveTaskProps) {
  return (
    <BlockTask
      {...p}
      kind="selectiverestudy"
      title="限时自选重学"
      instruction="两轮分别学习新词对、先回忆、重学、再回忆。自选轮每个时段选一项，指定轮按系统给定的项目重学。"
      example="可重学刚才忘记的词，也可再次选同一项。每次选择结束后才显示完整词对。"
      activity={activity}
      material={material}
      practiceFeedback={(rows) =>
        '刚才自己选择了 ' +
        rows.filter((r) => r.self).reduce((n, x) => n + x.picks, 0) +
        ' 次重学。正式阶段每个选择时段都可以重新决定。'
      }
    />
  )
}
