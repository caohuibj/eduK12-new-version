import React, { useMemo } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { TwoStageChoiceTask } from '../shared/TwoStageChoiceTask'
import { plan, practice, answer, timing, stimulusVersion, type Item } from './protocol'
export function AxCptTask(props: CognitiveTaskProps) {
  const c = props.taskContext
  const total = Number(c.config.totalTrials)
  const formal = useMemo(
    () =>
      c.testType === 'axcpt' &&
      c.engineVersion === '1.0.0' &&
      c.scoringVersion === '1.0.0' &&
      c.config.stimulusSetVersion === stimulusVersion &&
      [40, 80, 120].includes(total) &&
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
      title="情境线索持续操作 AX-CPT"
      description="先记住第一个字母。第二个字母出现时，只有 A 之后紧接 X 才选「目标组合」。其余都选「其他组合」。"
      example={<p className="two-stage-example">A → X 目标组合 D → X 其他组合</p>}
      hint="只在第二个字母出现时选择。正式作答窗口1.7秒，练习2.8秒；留意两个字母的顺序。"
      formal={formal}
      practice={practice}
      timing={timing}
      answer={answer}
      labels={['目标组合', '其他组合']}
      breakEvery={40}
      cue={(q: Item) => q.cue}
      target={(q: Item) => q.probe}
      feedback={(q) => q.cue + ' 接 ' + q.probe + '，所以选「' + (answer(q) === 0 ? '目标组合' : '其他组合') + '」。'}
      payload={(q, o) => ({ ...q, ...o })}
    />
  )
}
