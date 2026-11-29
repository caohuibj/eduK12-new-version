import React from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { BlockTask } from '../shared/BlockTask'
import type { Option } from '../shared/block-activities/protocol'
import { ink } from '../shared/block-activities/object-drawings'
import { activity, material } from './protocol'
import './shelf.css'
const drawings: Record<string, string> = {
  手表: 'watch',
  雨伞: 'umbrella',
  时钟: 'clock',
  扫帚: 'broom',
  台灯: 'lamp',
  椅子: 'chair',
}
const sizes: Record<string, number> = { '1': 30, '2': 42, '3': 55, '4': 68, '5': 81 }
function Shelf({
  options,
  disabled,
  choose,
}: {
  options: Option[]
  disabled: boolean
  choose: (s: string) => void
}) {
  return (
    <div className="reference-shelf">
      {options.map((o) => {
        const [position, back, size, name] = o.label.split('｜')
        return (
          <button
            type="button"
            key={o.value}
            data-backing={back}
            aria-label={o.label}
            disabled={disabled}
            onClick={() => choose(o.value)}
          >
            <span>{back === '背板' ? '背板' : '通格'}</span>
            <svg aria-hidden="true" viewBox="0 0 120 100" width={sizes[size]} height={sizes[size]}>
              <g fill="none" stroke="currentColor" strokeWidth="2.2">
                {ink[drawings[name]].map((d, i) => (
                  <path key={i} d={d} />
                ))}
              </g>
            </svg>
            <span>
              {position} · {name}
            </span>
          </button>
        )
      })}
    </div>
  )
}
export function Task(p: CognitiveTaskProps) {
  return (
    <BlockTask
      {...p}
      kind="referentialcommunication"
      title="共同知识下的指称沟通"
      instruction="有时同伴在架子对面，请按他能看到的物品选。有时屏幕会给出一条选格规则。每次先看本轮的指令。"
      example="背板挡住同伴的视线，通格两边都看得到。只在符合本轮条件的同类物品中比较大小。"
      activity={activity}
      material={material}
      Choices={Shelf}
      practiceFeedback={(rows) =>
        '已按两种指令各练习一次，答对 ' + rows.filter((r) => r.correct).length + ' 题。'
      }
    />
  )
}
