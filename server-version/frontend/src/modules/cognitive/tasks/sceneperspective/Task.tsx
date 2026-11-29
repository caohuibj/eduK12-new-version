import React, { useMemo } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { UntimedChoiceTask } from '../shared/UntimedChoiceTask'
import { formalItems, practiceRound, answerFor, type Item } from './protocol'
import { Question, Option, Example } from './Stimulus'
import { choices, explain } from './wording'
import './style.css'

export function Task(props: CognitiveTaskProps) {
  const total = Number(props.taskContext.config.totalTrials)
  const formal = useMemo(
    () => formalItems(props.taskContext.randomSeed, total),
    [props.taskContext.randomSeed, total],
  )
  return (
    <UntimedChoiceTask
      {...props}
      title="场景视角选择"
      description={
        <p>
          地图底边是你现在的位置。找到相机和它朝向桌子中央的箭头，想象自己站到那里，再选出三件物体的左右、远近都对的图。
        </p>
      }
      example={<Example />}
      hint={
        '需要能分清球、圆锥和方块，并看清地图中的相机标记。先做3道练习。' +
        (total > 16 ? '每16道正式题后可以休息。' : '')
      }
      formal={formal}
      practice={practiceRound}
      prompt={(item: Item) => (
        <div className="scene-task">
          <Question item={item} />
        </div>
      )}
      options={(item) =>
        choices.map((label, index) => ({ label, visual: <Option item={item} index={index} /> }))
      }
      answer={answerFor}
      explanation={explain}
      breakEvery={16}
      payload={(item, selected, interrupted, observation) => ({
        itemId: item.id,
        choice: interrupted ? null : selected,
        interrupted,
        responseMs: interrupted || selected === null ? null : observation.responseMs,
        input: interrupted || selected === null ? null : observation.input,
      })}
    />
  )
}
