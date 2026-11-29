import React, { useMemo } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { UntimedChoiceTask } from '../shared/UntimedChoiceTask'
import { symbolQuantityPlan, symbolQuantityPractice, type QuantityItem } from './protocol'
import './quantity.css'

function DotArray({ mask, n, ink, label }: { mask: number; n: number; ink: QuantityItem['ink']; label: string }) {
  const width = (ink === 'fixedDot' ? 61 : 78 * Math.sqrt(2 / n)) + '%'
  return <span className="quantity-array" aria-label={label} role="img">
    {Array.from({ length: 16 }, (_, i) => <span key={i}>{(mask & (1 << i)) !== 0 && <i data-dot="" style={{ width }} />}</span>)}
  </span>
}
function prompt(q: QuantityItem) {
  return q.direction === 'numberToDots'
    ? <><h2>哪一组点和这个数字一样多？</h2><strong className="quantity-number" aria-label={'目标数字 ' + q.target}>{q.target}</strong></>
    : <><h2>哪个数字表示这些点的个数？</h2><DotArray mask={q.masks[0]} n={q.target} ink={q.ink} label="目标点阵" /></>
}
function options(q: QuantityItem) {
  return q.options.map((n, i) => q.direction === 'numberToDots'
    ? { label: '点阵 ' + 'ABC'[i], visual: <DotArray mask={q.masks[i]} n={n} ink={q.ink} label={'选项' + 'ABC'[i] + '的点阵'} /> }
    : { label: '数字 ' + n, visual: <strong className="quantity-option-number">{n}</strong> })
}

export function SymbolQuantityTask(props: CognitiveTaskProps) {
  const { randomSeed, config } = props.taskContext
  const plan = useMemo(() => symbolQuantityPlan(randomSeed, Number(config.totalTrials)), [randomSeed, config.totalTrials])
  return <UntimedChoiceTask {...props} title="数字与点阵双向匹配"
    description="有时先看一个数字，选出数量相同的一组点。有时先看到一组点，选表示它们个数的数字。每一题都要恰好一样多。"
    example={<div className="quantity-example"><strong>3</strong><span aria-hidden="true">↔</span>
      <DotArray mask={0x0412} n={3} ink="fixedDot" label="三个点的示例" /><p>这里有3个点。看到数字3，就找3个点；看到这组点，就找数字3。</p></div>}
    hint="可以一个个数。点的大小和排列会变化，只看个数。练习两种方向各2题。正式每16题一组，组间可休息。"
    eligible={{ question: '你认识数字2到9，能自己把看到的点逐个数清吗？',
      confirm: '我认识这些数字，也会数点', decline: '还不熟悉', stop: '请先和组织者练习认读2到9并逐一点数，准备好再参加。' }}
    formal={plan} practice={round => symbolQuantityPractice(randomSeed, round)} breakEvery={16}
    prompt={prompt} options={options} answer={q => q.options.indexOf(q.target)}
    explanation={q => q.direction === 'numberToDots'
      ? '目标数字是' + q.target + '。逐个数，选项' + 'ABC'[q.options.indexOf(q.target)] + '恰好有' + q.target + '个点。'
      : '从上往下逐行数，图中共有' + q.target + '个点，所以选数字' + q.target + '。'}
    payload={(q, answerIndex, interrupted) => ({ itemId: q.itemId, answerIndex, interrupted })} />
}
