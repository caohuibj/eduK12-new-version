import React from 'react'
import { choices } from './wording'
import { type Anchor, type Item, practiceItems } from './protocol'

// Original single-stroke skeletons in a 100 × 100 component box; no system font or encoded whole glyph.
const strokes: Record<Anchor, string[]> = {
  water: ['M28 12 Q42 18 50 29', 'M16 41 Q31 45 40 53', 'M20 88 Q40 71 61 54'],
  heart: ['M27 30 Q24 46 16 55', 'M59 26 Q73 32 81 45', 'M49 10 V91'],
  blade: ['M29 24 V65', 'M69 8 V81 Q69 91 51 83'],
  seal: ['M25 14 H77 V61 Q76 68 60 61', 'M27 16 V93'],
  roof: ['M44 10 Q52 14 58 26', 'M17 34 Q15 48 9 57', 'M19 33 H88 L79 53'],
  grass: ['M8 52 H92', 'M31 25 L33 75', 'M67 25 L65 75'],
  fire: ['M18 34 Q16 61 7 76', 'M36 38 Q41 53 43 75', 'M57 36 Q65 52 69 73', 'M78 31 Q91 48 96 68'],
  dish: ['M17 25 V73', 'M18 26 H82 V74', 'M40 28 V73', 'M59 28 V73', 'M6 76 H94'],
}
const heads = [
  ['M14 22 L73 16', 'M46 10 L42 48', 'M20 43 L78 36'],
  ['M21 14 V39 L74 34', 'M52 9 L46 48', 'M15 47 H84'],
  ['M20 13 L33 25', 'M74 11 L58 31', 'M13 38 H83'],
  ['M18 19 H76 L58 31', 'M47 11 V46', 'M25 44 L67 38'],
  ['M72 11 L24 24', 'M30 25 L23 45', 'M30 31 H81'],
  ['M20 14 L50 28', 'M74 11 L44 41', 'M14 46 H84'],
  ['M20 14 H70', 'M35 15 V42', 'M63 15 L58 42', 'M16 47 H82'],
]
const tails = [
  ['M19 59 H68 L59 71', 'M43 51 V89 Q40 93 29 86', 'M57 74 L81 88'],
  ['M16 60 L77 53', 'M49 51 L38 73 L74 66', 'M31 82 L82 78'],
  ['M18 54 L33 67', 'M69 51 L57 71', 'M43 57 V83 L76 81', 'M18 88 L35 74'],
  ['M17 58 H72 L68 86', 'M30 68 H60', 'M42 50 L39 88'],
]
function part(paths: string[], x: number, y: number, width: number, height: number) {
  return (
    <g transform={`translate(${x} ${y}) scale(${width / 100} ${height / 100})`}>
      {paths.map((d, i) => (
        <path
          key={i}
          d={d}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          vectorEffect="non-scaling-stroke"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </g>
  )
}
export function Glyph({ item }: { item: Item }) {
  const side = item.slot === 'left' || item.slot === 'right',
    first = item.slot === 'left' || item.slot === 'top'
  const carrier = [...heads[item.partner % 7], ...tails[Math.floor(item.partner / 7)]]
  const anchor = strokes[item.anchor]
  return (
    <svg className="ort-glyph" viewBox="0 0 112 112" role="img" aria-label="待判断的位置组合图形">
      <rect x="1" y="1" width="110" height="110" rx="8" fill="#fcfbf7" stroke="#d8d5cb" />
      {side ? (
        <>
          {part(anchor, first ? 8 : 73, 18, 31, 76)}
          {part(carrier, first ? 41 : 10, 14, 59, 84)}
        </>
      ) : (
        <>
          {part(anchor, 15, first ? 8 : 72, 82, 31)}
          {part(carrier, 23, first ? 39 : 8, 66, 63)}
        </>
      )}
    </svg>
  )
}

export function Question({ item }: { item: Item }) {
  return (
    <>
      <Glyph item={item} />
      <h3>部件的位置合适吗？</h3>
    </>
  )
}
export function Option({ index }: { item: Item; index: number }) {
  return <>{choices[index]}</>
}
export function Example() {
  return (
    <div className="ort-demo">
      <Glyph item={practiceItems[0]} />
      <p>三点水和“河”一样在左边。这幅图应选「位置合适」。图形不需要有读音。</p>
    </div>
  )
}
