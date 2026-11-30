import { useMemo } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { TwoStageChoiceTask } from '../shared/TwoStageChoiceTask'
import {
  blockSize,
  cueMs,
  formalPlan,
  practicePlan,
  required,
  windowMs,
  type Shape,
  type Item,
} from './protocol'

export function Compound({ global, local }: { global: Shape; local: Shape }) {
  const points = Array.from({ length: 16 }, (_, i) => {
    if (global === 'circle') {
      const angle = (i * Math.PI) / 8
      return [80 + 50 * Math.cos(angle), 80 + 50 * Math.sin(angle)]
    }
    const offset = (i % 4) * 25
    switch (Math.floor(i / 4)) {
      case 0:
        return [30 + offset, 30]
      case 1:
        return [130, 30 + offset]
      case 2:
        return [130 - offset, 130]
      default:
        return [30, 130 - offset]
    }
  })
  return (
    <svg
      role="img"
      aria-label="由十六个小形状组成的轮廓"
      viewBox="0 0 160 160"
      width="154"
      height="154"
      style={{ display: 'inline-block', maxWidth: '100%', verticalAlign: 'middle' }}
    >
      <g fill="currentColor">
        {points.map(([x, y], i) =>
          local === 'circle' ? (
            <circle key={i} cx={x} cy={y} r={4.5} />
          ) : (
            <rect key={i} x={x - 4} y={y - 4} width={8} height={8} />
          ),
        )}
      </g>
    </svg>
  )
}
const labels = ['圆形', '方形'] as const
const describe = (shape: Shape) => (shape === 'circle' ? '圆形' : '方形')
export function HierarchicalShiftTask(props: CognitiveTaskProps) {
  const total = Number(props.taskContext.config.totalTrials)
  const formal = useMemo(
    () => formalPlan(props.taskContext.randomSeed, total),
    [props.taskContext.randomSeed, total],
  )
  return (
    <TwoStageChoiceTask
      {...props}
      title="整体与局部目标交替搜索"
      description="留意每题提示。「看整体」时判断所有小块排成的大轮廓；「看局部」时判断单个小块的形状。"
      example={
        <div>
          <Compound global="square" local="circle" />
          <p>小圆排成一个大方形。提示看整体时选方形；提示看局部时选圆形。</p>
        </div>
      }
      hint={
        '圆形始终按左方向键或左边按钮，方形始终按右。请等图形出现再作答，整次使用同一种方式。四道练习都答对后进入正式。正式共' +
        total +
        '题，每题有2秒可以选择。每17题为一组，组间可休息。若看不清小形状，请先告知组织者。'
      }
      formal={formal}
      practice={round => practicePlan(props.taskContext.randomSeed, round)}
      breakEvery={blockSize}
      labels={labels}
      timing={(_, practice) => ({
        fixMs: 300,
        cueMs: practice ? 900 : cueMs,
        gapMs: 0,
        windowMs: practice ? 5000 : windowMs,
      })}
      cue={(q: Item) => <strong>{q.level === 'global' ? '看整体' : '看局部'}</strong>}
      target={(q) => <Compound global={q.global} local={q.local} />}
      answer={required}
      feedback={(q) =>
        (q.level === 'global' ? '提示看整体，所有小块排列成的轮廓是' : '提示看局部，单个小块是') +
        describe(q[q.level]) +
        '。'
      }
      payload={(q, o) => ({ itemId: q.id, ...o })}
    />
  )
}
