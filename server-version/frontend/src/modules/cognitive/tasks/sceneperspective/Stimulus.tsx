import React from 'react'
import { choices } from './wording'
import {
  cameraCoordinates,
  practiceItems,
  type Landmark,
  type ObjectKind,
  type Side,
  type Item,
} from './protocol'

const paints = { ball: '#bd5929', cone: '#257359', cube: '#386ab1' }
function shape(kind: ObjectKind, cx: number, base: number, scale: number) {
  return (
    <g
      transform={`translate(${cx} ${base}) scale(${scale})`}
      stroke="#273645"
      strokeWidth="1.6"
      strokeLinejoin="round"
    >
      {kind === 'ball' ? (
        <>
          <circle cy="-13" r="13" fill={paints.ball} />
          <path d="M-7 -17 Q-6 -21 -2 -22" fill="none" stroke="#ffe3c8" strokeWidth="2.6" />
        </>
      ) : kind === 'cone' ? (
        <>
          <path d="M0 -31 L15 -3 Q0 4 -15 -3 Z" fill={paints.cone} />
          <path d="M0 -31 L3 -4 Q10 -3 15 -3" fill="none" stroke="#b7dbc1" strokeWidth="1.1" />
        </>
      ) : (
        <>
          <path d="M-12 -21 L0 -27 L13 -22 L13 -4 L1 2 L-12 -3 Z" fill={paints.cube} />
          <path d="M-12 -21 L1 -16 L13 -22 M1 -16 V1" fill="none" stroke="#cee2f7" />
        </>
      )}
    </g>
  )
}
const marker = {
  south: [72, 100, 0],
  east: [128, 55, 270],
  north: [72, 11, 180],
  west: [16, 55, 90],
} as const
function Camera({ side }: { side: Side }) {
  const [x, y, rotation] = marker[side]
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotation})`}>
      <path d="M0 -10 L-5 -3 H5 Z" fill="#26343d" />
      <rect x="-8" y="-2" width="16" height="10" rx="2" fill="#26343d" />
      <circle cy="3" r="2.7" fill="white" />
    </g>
  )
}
export function MapView({ item }: { item: Item }) {
  return (
    <svg
      className="scene-map"
      viewBox="0 0 146 125"
      role="img"
      aria-label="三个物体的桌面地图，相机图标和箭头标出指定观察位置"
    >
      <rect x="26" y="19" width="94" height="73" rx="5" fill="#f3efe3" stroke="#a49d86" />
      {item.objects.map((o) => (
        <g key={o.kind}>{shape(o.kind, 73 + o.x * 21, 61 - o.z * 16, 0.45)}</g>
      ))}
      <Camera side={item.target} />
      <text x="73" y="121" textAnchor="middle" fontSize="10" fontWeight="600" fill="#35434d">
        {item.target === 'south' ? '你和相机' : '你的位置'}
      </text>
      {item.target !== 'south' && <path d="M73 97 l-4 7 h8z" fill="#517787" />}
    </svg>
  )
}
function project(object: Landmark, side: Side) {
  const [horizontal, depth] = cameraCoordinates(object, side)
  const scale = 1 / (1 + depth * 0.13)
  return {
    kind: object.kind,
    depth,
    cx: 80 + horizontal * 31 * scale,
    y: 50 - depth * 7.7,
    scale: 0.91 * scale,
  }
}
export function SceneView({ item, side }: { item: Item; side: Side }) {
  const objects = item.objects.map((o) => project(o, side)).sort((a, b) => b.depth - a.depth)
  return (
    <svg className="scene-photo" viewBox="0 0 160 75" aria-hidden="true" focusable="false">
      <rect x=".5" y=".5" width="159" height="74" rx="5" fill="#f6f8f9" stroke="#c8d1d8" />
      <path d="M34 17 H126 L158 68 H2 Z" fill="#eee9da" stroke="#b5aa90" />
      {objects.map((o) => (
        <g key={o.kind}>{shape(o.kind, o.cx, o.y, o.scale)}</g>
      ))}
    </svg>
  )
}

export function Question({ item }: { item: Item }) {
  return (
    <>
      <MapView item={item} />
      <h3>哪幅图是相机拍到的？</h3>
    </>
  )
}
export function Option({ item, index }: { item: Item; index: number }) {
  return (
    <>
      <SceneView item={item} side={item.options[index]} />
      <span>{choices[index]}</span>
    </>
  )
}
export function Example() {
  const item = practiceItems[2]
  return (
    <div className="scene-example">
      <MapView item={item} />
      <div>
        <SceneView item={item} side={item.target} />
        <p>相机在对面，朝着桌子中央。从相机看，方块在右、圆锥在左。</p>
      </div>
    </div>
  )
}
