import React, { useMemo } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { UntimedChoiceTask } from '../shared/UntimedChoiceTask'
import { fractionRelation, fractionRelationsPlan, fractionRelationsPractice, responses, type Fraction, type FractionItem } from './protocol'
import './fractionrelations.css'

const choices = [{ label: '左边较大' }, { label: '相等' }, { label: '右边较大' }]
const labels = { left: '左边较大', equal: '相等', right: '右边较大' }

function NumberFraction({ value, side }: { value: Fraction; side: 'left' | 'right' }) {
  const text = value.join('/')
  return <span className="fr-number" role="img" data-side={side} data-fraction={text}
    aria-label={(side === 'left' ? '左边分数 ' : '右边分数 ') + text}>
    <span aria-hidden="true">{value[0]}</span><span aria-hidden="true">{value[1]}</span>
  </span>
}

function Prompt({ item }: { item: FractionItem }) {
  return <div className="fr-prompt"><h2>哪边的分数较大，还是相等？</h2>
    <div className="fr-pair"><NumberFraction value={item.left} side="left" /><NumberFraction value={item.right} side="right" /></div>
  </div>
}

function EqualExample() {
  return <div className="fr-example"><p>两条纸带一样长。涂满二分之一或四分之二，涂到的地方一样长，应选「相等」。</p>
    {([2, 4] as const).map(parts => <div className="fr-strip-row" key={parts}>
      <span>{parts / 2}/{parts}</span><span className="fr-strip" role="img" aria-label={'平均分成' + parts + '份，涂其中' + parts / 2 + '份'}>
        {Array.from({ length: parts }, (_, i) => <i key={i} className={i < parts / 2 ? 'fr-fill' : undefined} />)}
      </span>
    </div>)}
  </div>
}

function explanation(q: FractionItem) {
  const [a, b] = q.left, [c, d] = q.right
  const answer = fractionRelation(q.left, q.right)
  if (q.structure === 'sameDenominator') return '每份一样大，取的份数越多，分数越大。这里' + Math.max(a, c) + '份比' + Math.min(a, c) + '份多，所以' + labels[answer] + '。'
  if (q.structure === 'sameNumerator') return '两边都取' + a + '份。同一个整体分成的份数越少，每份越大，所以' + labels[answer] + '。'
  let denominator = Math.max(b, d)
  while (denominator % b || denominator % d) denominator++
  const leftUnits = a * (denominator / b), rightUnits = c * (denominator / d)
  return '把同一个整体平均分成' + denominator + '份。左边占' + leftUnits + '份，右边占' + rightUnits + '份，所以' + labels[answer] + '。'
}

export function FractionRelationsTask(props: CognitiveTaskProps) {
  const total = Number(props.taskContext.config.totalTrials)
  const formal = useMemo(() => fractionRelationsPlan(props.taskContext.randomSeed, total), [props.taskContext.randomSeed, total])
  return <UntimedChoiceTask {...props} title="分数大小与等值关系" description="比较表示同一个整体的两个分数。想想哪个更多，或者它们其实一样多。"
    example={<EqualExample />} hint="请先确认已经学过分数大小比较和等值分数。练习有5题，先试左边较大、相等和右边较大三种判断。每10道正式题之间可以休息。"
    eligible={{ question: '你已经学过比较分数大小，也学过不同的分数可以相等吗？', confirm: '学过，继续',
      decline: '还没有学过', stop: '请先请老师确认课堂进度，等学过分数比较和等值分数后再来尝试。' }}
    formal={formal} practice={fractionRelationsPractice} prompt={q => <Prompt item={q} />}
    options={() => choices} answer={q => responses.indexOf(fractionRelation(q.left, q.right))} explanation={explanation}
    payload={(q, index, interrupted) => ({ itemId: q.itemId, left: [...q.left], right: [...q.right],
      answer: index === null ? null : responses[index], interrupted })} breakEvery={10} />
}
