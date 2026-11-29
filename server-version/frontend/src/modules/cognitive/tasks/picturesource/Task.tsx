import React from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { BlockTask } from '../shared/BlockTask'
import { activity, material } from './protocol'
export function Task(p: CognitiveTaskProps) {
  return (
    <BlockTask
      {...p}
      kind="picturesource"
      title="图片来源记忆"
      instruction="记住每幅物品图和它所属的山册或海册。测试时先选是否见过；选见过后再选图册。"
      example="有时认得物品，却想不起册名。此时可以选「记不清」。"
      activity={activity}
      material={material}
      practiceFeedback={(rows) =>
        '这次认出旧图 ' +
        rows.filter((x) => x.old && x.yes).length +
        ' 张，册名也答对 ' +
        rows.filter((x) => x.sourceCorrect).length +
        ' 张。正式环节先做旧新判断。'
      }
    />
  )
}
