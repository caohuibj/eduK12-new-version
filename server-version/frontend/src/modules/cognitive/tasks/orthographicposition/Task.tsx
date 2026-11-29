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
      title="汉字部件位置判断"
      description={
        <p>
          拟字不需要认出来或读出来。请找出熟悉的部件，想一想它在常见字里通常出现在左、右、上还是下，再判断这里放得合不合适。
        </p>
      }
      example={<Example />}
      hint={
        '使用简化字。只看熟悉部件的位置，不用猜整字读音。先做4道练习。' +
        (total > 8 ? '每8道正式题后可以休息。' : '')
      }
      formal={formal}
      practice={practiceRound}
      prompt={(item: Item) => (
        <div className="ort-task">
          <Question item={item} />
        </div>
      )}
      options={(item) =>
        choices.map((label, index) => ({ label, visual: <Option item={item} index={index} /> }))
      }
      answer={answerFor}
      explanation={explain}
      breakEvery={8}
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
