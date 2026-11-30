import { useEffect, useRef, useState } from 'react'
import type { ReasoningChoice, ReasoningItem, Voxel } from './reasoning-types'

type Tile = [number, number, number, number]
const shapeNames = ['圆形', '三角形', '方形']
const positions = ['靠左', '居中', '靠右']
const marks = ['空心', '有中心圆点', '有斜线']

export function MatrixTile({ value }: { value: Tile | null }) {
  const label = value ? [value[1] + 1 + ' 个' + shapeNames[value[0]], positions[value[2]], marks[value[3]]].join('，') : '缺少的格子'
  return <svg role="img" aria-label={label} viewBox="0 0 96 96" className="block w-full max-w-24 min-w-16 shrink-0"
    style={{ background: '#fff', border: '1px solid #aab5c6', borderRadius: 4 }}>
    {value ? Array.from({ length: value[1] + 1 }, (_, i) => {
      const [shape, count, position, mark] = value
      const x = [28, 48, 68][position] + (i - count / 2) * 14
      return <g key={i} transform={`translate(${x},48)`} fill="none" stroke="#172d49" strokeWidth="1.4">
        {shape === 0 ? <circle r="6" /> : shape === 1 ? <path d="M0 -6 L6 6 L-6 6 Z" /> : <rect x="-6" y="-6" width="12" height="12" />}
        {mark === 1 ? <circle r="1.5" fill="#172d49" stroke="none" /> : mark === 2 ? <path d="M-3 3 L1 -1 M0 4 L3 1" /> : null}
      </g>
    }) : <text x="48" y="56" textAnchor="middle" fill="#172d49" fontSize="24">?</text>}
  </svg>
}

export function MatrixGrid({ cells }: { cells: (Tile | null)[][] }) {
  return <div className="grid w-fit grid-cols-3 gap-1" role="group" aria-label="九宫格">
    {cells.flatMap((row, y) => row.map((tile, x) =>
      <div key={x + y * 3} aria-label={`第 ${y + 1} 行第 ${x + 1} 列`}><MatrixTile value={tile} /></div>))}
  </div>
}

type LogicItem = Extract<ReasoningItem, { task: 'G02' }>
const ruleLabels: Record<LogicItem['constraints'][number]['type'], (x: string, y: string) => string> = {
  before: (x, y) => x + '在' + y + '左边（不要求相邻）',
  immediateBefore: (x, y) => x + '紧挨着' + y + '且在左边',
  adjacent: (x, y) => x + '与' + y + '相邻（不限定左右）',
  notAdjacent: (x, y) => x + '与' + y + '不相邻',
}

export function ActorOrder({ actors }: { actors: string[] }) {
  return <span className="inline-flex flex-wrap items-center gap-1">
    <span className="mr-1 text-xs">最左</span>
    {actors.map(actor => <span key={actor} className="rounded border border-slate-400 bg-white px-2 py-1 font-semibold text-slate-900">{actor}</span>)}
    <span className="ml-1 text-xs">最右</span>
  </span>
}

export function LogicStimulus({ item }: { item: LogicItem }) {
  const [scratch, setScratch] = useState(item.actors)
  const dragIndex = useRef<number | null>(null)
  const move = (from: number, to: number) => setScratch(current => {
    if (from === to || from < 0 || from >= current.length || to < 0 || to >= current.length) return current
    const next = [...current]
    next.splice(to, 0, ...next.splice(from, 1))
    return next
  })
  return <div className="space-y-3">
    <ul className="list-disc space-y-1 pl-5" aria-label="排布条件">
      {item.constraints.map(({ type, x, y }) => <li key={type + ':' + x + ':' + y}>{ruleLabels[type](x, y)}</li>)}
    </ul>
    <fieldset className="rounded-lg border border-slate-300 p-3">
      <legend className="px-1 text-sm font-medium">排布草稿</legend>
      <div className="flex flex-wrap gap-2">
        {scratch.map((actor, i) => <div key={actor} draggable
          onDragStart={event => {
            dragIndex.current = i
            event.dataTransfer.setData('text/plain', actor)
            event.dataTransfer.effectAllowed = 'move'
          }}
          onDragEnd={() => { dragIndex.current = null }}
          onDragOver={event => event.preventDefault()}
          onDrop={event => {
            event.preventDefault()
            if (dragIndex.current !== null) move(dragIndex.current, i)
            dragIndex.current = null
          }}
          className="flex items-center gap-1 rounded border border-slate-300 p-1">
          <button type="button" className="min-h-11 min-w-9" aria-label={actor + '向左移'} disabled={i === 0} onClick={() => move(i, i - 1)}>←</button>
          <span>{actor}</span>
          <button type="button" className="min-h-11 min-w-9" aria-label={actor + '向右移'} disabled={i === scratch.length - 1} onClick={() => move(i, i + 1)}>→</button>
        </div>)}
      </div>
      <p className="mt-1 text-sm">可拖动角色，或用左右按钮调整。草稿只在此页使用。</p>
    </fieldset>
  </div>
}

type Axis = 'X' | 'Y' | 'Z'
type Direction = 'iso' | 'front' | 'top' | 'side'
const directions = { iso: '固定立体图', front: '正视图', top: '俯视图', side: '侧视图' } as const
const project = ([x, y, z]: Voxel): [number, number] => [16 * (x - y), 8 * (x + y) - 16 * z]
const midpoint = (points: Voxel[], i: number) => (Math.min(...points.map(point => point[i])) + Math.max(...points.map(point => point[i]))) / 2
const axes = ['X', 'Y', 'Z'] as const
const shade = ['#a9b5c3', '#72839a', '#e7edf4']
const corners = [[0, 0], [1, 0], [1, 1], [0, 1]] as const
const add = (p: Voxel, other: Voxel): Voxel => [p[0] + other[0], p[1] + other[1], p[2] + other[2]]
const total = (p: Voxel) => p[0] + p[1] + p[2]

function rotate(point: Voxel, rotation: { axis: Axis; angle: number }): Voxel {
  const i = axes.indexOf(rotation.axis)
  const v = (i + 1) % 3
  const w = (i + 2) % 3
  const result: Voxel = [...point]
  result[v] = point[v] * Math.cos(rotation.angle) - point[w] * Math.sin(rotation.angle)
  result[w] = point[v] * Math.sin(rotation.angle) + point[w] * Math.cos(rotation.angle)
  return result
}

function visibleFaces(voxels: Voxel[], rotation?: { axis: Axis; angle: number }) {
  const occupied = new Set(voxels.map(voxel => voxel.join(',')))
  const faces = voxels.flatMap(voxel => axes.flatMap((_, axis) => (rotation ? [-1, 1] : [1]).flatMap(sign => {
    const normal: Voxel = [0, 0, 0]
    normal[axis] = sign
    if (occupied.has(add(voxel, normal).join(',')) || (rotation && total(rotate(normal, rotation)) < 0.00001)) return []
    const vertices = corners.map(([u, v]) => {
      const point: Voxel = [...voxel]
      point[axis] += Number(sign === 1)
      point[(axis + 1) % 3] += u
      point[(axis + 2) % 3] += v
      return rotation ? rotate(point, rotation) : point
    })
    return [{ vertices, shade: shade[axis], depth: vertices.reduce((sum, point) => sum + total(point), 0) / 4,
      id: voxel.join(',') + ':' + axis + ':' + sign }]
  })))
  return faces.sort((a, b) => a.depth - b.depth || a.id.localeCompare(b.id, 'en'))
}

export function VoxelView({ voxels, direction, label, rotation }: {
  voxels: Voxel[]; direction: Direction; label: string; rotation?: { axis: Axis; angle: number }
}) {
  if (direction === 'iso') {
    const faces = visibleFaces(voxels, rotation)
    const screen = faces.map(face => ({ ...face, points: face.vertices.map(project) }))
    const points = screen.flatMap(face => face.points)
    const cx = (Math.max(...points.map(point => point[0])) + Math.min(...points.map(point => point[0]))) / 2
    const cy = (Math.max(...points.map(point => point[1])) + Math.min(...points.map(point => point[1]))) / 2
    return <svg role="img" aria-label={label + '，' + directions[direction]} viewBox="0 0 188 172" className="h-auto w-28 shrink-0 sm:w-32">
      {screen.map(face => <polygon key={face.id} points={face.points.map(([x, y]) => [94 + x - cx, 86 + y - cy].join(',')).join(' ')}
        fill={face.shade} stroke="#1d334d" strokeWidth="1.35" strokeLinejoin="round" />)}
    </svg>
  }
  const [h, v, sign] = direction === 'front' ? [0, 2, -1] : direction === 'side' ? [1, 2, -1] : [0, 1, -1]
  const cx = midpoint(voxels, h)
  const cy = midpoint(voxels, v)
  const projected = new Map(voxels.map(voxel => [`${voxel[h]},${voxel[v]}`, voxel] as const))
  return <svg role="img" aria-label={label + '，' + directions[direction]} viewBox="0 0 188 172" className="h-auto w-28 shrink-0 sm:w-32">
    {Array.from(projected, ([key, voxel]) => <rect key={key} x={86 + 16 * (voxel[h] - cx)} y={78 + sign * 16 * (voxel[v] - cy)}
      width="16" height="16" fill="#c5d2e2" stroke="#1d334d" strokeWidth="1.35" />)}
  </svg>
}

export function RotationDirections({ direction, change }: { direction: Direction; change: (value: Direction) => void }) {
  return <div className="flex flex-wrap gap-2" role="group" aria-label="形状的补充视图">
    {(Object.keys(directions) as Direction[]).map(value => <button type="button" key={value} aria-pressed={value === direction}
      className="btn-secondary min-h-11 aria-pressed:border-slate-700 aria-pressed:bg-slate-200"
      onClick={() => change(value)}>{directions[value]}</button>)}
  </div>
}

export function RotationAxis({ axis, turns }: { axis: Axis; turns: 1 | 3 }) {
  return <p className="flex flex-wrap items-center gap-2">
    <span aria-hidden="true" className="text-2xl">{turns === 1 ? '↺' : '↻'}</span>
    <span>从 {axis} 轴正端向原点看，逆时针旋转 {turns * 90}°{turns === 3 ? '（等价于顺时针 90°）' : ''}。</span>
  </p>
}

export function ReasoningOptionArt({ item, id, auxiliary }: { item: ReasoningItem; id: ReasoningChoice; auxiliary: Direction }) {
  if (item.task === 'G01') return <MatrixTile value={item.options.find(o => o.id === id)!.value} />
  if (item.task === 'G02') return <ActorOrder actors={item.options.find(o => o.id === id)!.value} />
  const voxels = item.options.find(o => o.id === id)!.value
  return <div className="flex flex-wrap gap-1">
    <VoxelView voxels={voxels} direction="iso" label={'选项 ' + id} />
    {auxiliary !== 'iso' && <VoxelView voxels={voxels} direction={auxiliary} label={'选项 ' + id} />}
  </div>
}

const demoVoxels: Voxel[] = [[0, 0, 0], [1, 0, 0], [2, 0, 0], [0, 1, 0], [0, 0, 1]]

export function RotationDemo() {
  const [axis, setAxis] = useState<Axis>('X')
  const [angle, setAngle] = useState(0)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!attempt) return
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setAngle(Math.PI / 2)
      return
    }
    const start = performance.now()
    let frame = 0
    const draw = (now: number) => {
      const progress = Math.min(1, (now - start) / 750)
      setAngle(progress * Math.PI / 2)
      if (progress < 1) frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [attempt])
  return <div className="space-y-2">
    <p>X 向右，Y 向后，Z 向上。依次查看三个轴的演示。</p>
    <div className="flex flex-wrap gap-2">{axes.map(value =>
      <button key={value} type="button" className="btn-secondary min-h-11" aria-pressed={value === axis}
        onClick={() => { setAxis(value); setAngle(0); setAttempt(n => n + 1) }}>绕 {value} 轴旋转</button>)}</div>
    <RotationAxis axis={axis} turns={1} />
    <div className="flex gap-3">
      <VoxelView voxels={demoVoxels} direction="iso" label="旋转前的示范图" />
      <VoxelView voxels={demoVoxels} direction="iso" label="旋转后的示范图" rotation={{ axis, angle }} />
    </div>
  </div>
}
