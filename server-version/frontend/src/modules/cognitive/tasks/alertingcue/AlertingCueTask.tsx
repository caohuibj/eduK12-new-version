import React, { useMemo } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { TwoStageChoiceTask } from '../shared/TwoStageChoiceTask'
import { plan, practice, answer, timing, stimulusVersion, type Item } from './protocol'
export function AlertingCueTask(props: CognitiveTaskProps) {
  const c = props.taskContext
  const total = Number(c.config.totalTrials)
  const formal = useMemo(
    () =>
      c.testType === 'alertingcue' &&
      c.engineVersion === '1.0.0' &&
      c.scoringVersion === '1.0.0' &&
      c.config.stimulusSetVersion === stimulusVersion &&
      [24, 48, 96].includes(total) &&
      c.randomSeed
        ? plan(c.randomSeed, total)
        : [],
    [c, total],
  )
  if (!formal.length) return <p role="alert">冻结的材料或档位无法识别，请联系组织者。</p>
  return (
    <TwoStageChoiceTask
      {...props}
      key={c.sessionId + '/' + c.attemptNo}
      title="非空间预警提示反应"
      description="正中央空心环有时提前短暂出现，等待同一位置的左右箭头。只在箭头出现后报告方向。"
      example={<p className="two-stage-example">＋ → ○ → ＋ → ← 看到左箭头，选「向左」。没有圆环时也等箭头。</p>}
      hint="看清左右箭头再按。正式箭头最多显示1.5秒，练习2.6秒；出现空心环时继续等待。"
      formal={formal}
      practice={practice}
      timing={timing}
      answer={answer}
      labels={['向左', '向右']}
      breakEvery={24}
      cue={(q: Item) => (q.warning ? '○' : '+')}
      target={(q: Item) => (q.direction === 'left' ? '←' : '→')}
      feedback={(q) =>
        (q.warning ? '圆环只是预警。' : '没有圆环也等箭头。') +
        '这一次箭头向' +
        (q.direction === 'left' ? '左。' : '右。')
      }
      payload={(q, o) => ({ ...q, ...o })}
    />
  )
}
